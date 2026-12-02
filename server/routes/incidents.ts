import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { nowManilaISO } from '../config.js';
import { logAudit, requireAuth, requireRole } from '../middleware/auth.js';
import { WORKFLOW_STATUSES } from '../db/schema.js';
import { createNotification } from '../services/notifications.js';
import { broadcastEvent } from '../services/realtime.js';

export const incidentsRouter = Router();

incidentsRouter.use(requireAuth);

function isAssignedToAgency(db: ReturnType<typeof getDb>, incidentId: number, agencyId: number | null): boolean {
  if (!agencyId) return false;
  const row = db
    .prepare(
      `SELECT id FROM incident_assignments
       WHERE incident_id = ? AND agency_id = ? AND acceptance_status IN ('pending', 'accepted')`
    )
    .get(incidentId, agencyId);
  return Boolean(row);
}

incidentsRouter.get('/dashboard', (req, res) => {
  const db = getDb();
  const user = req.user!;

  let whereClause = '1=1';
  const params: (string | number)[] = [];

  if (user.role === 'resident') {
    whereClause = 'ei.reporter_user_id = ?';
    params.push(user.id);
  } else if (user.role === 'responder') {
    if (!user.isResponderApproved || !user.agencyId) {
      res.status(403).json({ error: 'Responder account is not approved.' });
      return;
    }
    whereClause = `EXISTS (
      SELECT 1 FROM incident_assignments ia
      WHERE ia.incident_id = ei.id AND ia.agency_id = ? AND ia.acceptance_status != 'reassigned'
    )`;
    params.push(user.agencyId);
  }

  const incidents = db
    .prepare(
      `SELECT
        ei.id,
        ei.reference_number,
        ei.category_id,
        ec.name AS category_name,
        ec.color AS category_color,
        ec.icon AS category_icon,
        ei.barangay_id,
        b.name AS barangay_name,
        b.latitude AS barangay_lat,
        b.longitude AS barangay_lng,
        ei.location_details,
        ei.latitude,
        ei.longitude,
        ei.affected_count,
        ei.priority,
        ei.current_status,
        ei.is_public_advisory,
        ei.reported_at,
        ei.dispatched_at,
        ei.arrived_at,
        ei.resolved_at,
        ei.closed_at
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ${whereClause}
       ORDER BY ei.reported_at DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const incidentIds = incidents.map((i) => Number(i.id));
  const assignmentsByIncident = new Map<number, Array<Record<string, unknown>>>();

  if (incidentIds.length > 0) {
    const placeholders = incidentIds.map(() => '?').join(',');
    const assignRows = db
      .prepare(
        `SELECT
          ia.id, ia.incident_id, ia.agency_id, ea.code AS agency_code, ea.short_name AS agency_short_name,
          ia.assignment_type, ia.acceptance_status, ia.assigned_at, ia.responded_at, ia.escalation_notified_at
         FROM incident_assignments ia
         JOIN emergency_agencies ea ON ea.id = ia.agency_id
         WHERE ia.incident_id IN (${placeholders})
         ORDER BY ia.assigned_at ASC`
      )
      .all(...incidentIds) as Array<Record<string, unknown>>;

    for (const row of assignRows) {
      const incId = Number(row.incident_id);
      const list = assignmentsByIncident.get(incId) || [];
      list.push(row);
      assignmentsByIncident.set(incId, list);
    }
  }

  const enrichedIncidents: Array<Record<string, unknown>> = incidents.map((inc) => ({
    ...inc,
    mapLatitude: inc.latitude ?? inc.barangay_lat,
    mapLongitude: inc.longitude ?? inc.barangay_lng,
    hasExactGps: inc.latitude !== null && inc.longitude !== null,
    assignments: assignmentsByIncident.get(Number(inc.id)) || [],
  }));

  // Compute real KPIs from scoped incidents
  const totalReports = enrichedIncidents.length;
  const resolvedStatuses = new Set(['Resolved', 'Closed']);
  const activeEmergencies = enrichedIncidents.filter((i) => !resolvedStatuses.has(String(i.current_status))).length;
  const pendingReports = enrichedIncidents.filter((i) =>
    ['Report Submitted', 'Under Verification', 'Assigned to Department'].includes(String(i.current_status))
  ).length;
  const dispatchedCount = enrichedIncidents.filter((i) =>
    ['Responder Dispatched', 'Responder On Site', 'Assistance in Progress'].includes(String(i.current_status))
  ).length;
  const resolvedCount = enrichedIncidents.filter((i) => resolvedStatuses.has(String(i.current_status))).length;

  // Response time stats (in minutes)
  const dispatchDurations: number[] = [];
  const resolveDurations: number[] = [];
  for (const inc of enrichedIncidents) {
    const repMs = new Date(String(inc.reported_at)).getTime();
    if (inc.dispatched_at) {
      const d = (new Date(String(inc.dispatched_at)).getTime() - repMs) / 60000;
      if (d >= 0) dispatchDurations.push(d);
    }
    if (inc.resolved_at) {
      const r = (new Date(String(inc.resolved_at)).getTime() - repMs) / 60000;
      if (r >= 0) resolveDurations.push(r);
    }
  }
  const avgDispatchMinutes =
    dispatchDurations.length > 0
      ? Math.round((dispatchDurations.reduce((a, b) => a + b, 0) / dispatchDurations.length) * 10) / 10
      : null;
  const avgResolutionMinutes =
    resolveDurations.length > 0
      ? Math.round((resolveDurations.reduce((a, b) => a + b, 0) / resolveDurations.length) * 10) / 10
      : null;

  // By category & barangay & priority
  const byCategoryMap = new Map<string, { name: string; color: string; count: number }>();
  const byBarangayMap = new Map<string, { name: string; count: number }>();
  const byPriorityMap = new Map<string, number>();

  for (const inc of enrichedIncidents) {
    const catName = String(inc.category_name);
    const catEntry = byCategoryMap.get(catName) || { name: catName, color: String(inc.category_color), count: 0 };
    catEntry.count += 1;
    byCategoryMap.set(catName, catEntry);

    const bName = String(inc.barangay_name);
    const bEntry = byBarangayMap.get(bName) || { name: bName, count: 0 };
    bEntry.count += 1;
    byBarangayMap.set(bName, bEntry);

    const prio = String(inc.priority);
    byPriorityMap.set(prio, (byPriorityMap.get(prio) || 0) + 1);
  }

  // Active responders summary for admin/responder view
  let responderWorkload: unknown[] = [];
  if (user.role === 'admin' || user.role === 'responder') {
    responderWorkload = db
      .prepare(
        `SELECT
          ea.id AS agency_id,
          ea.code,
          ea.short_name,
          COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' THEN resp.id END) AS total_responders,
          COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' AND resp.availability_status IN ('available', 'on_duty') THEN resp.id END) AS available_responders,
          COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' AND resp.availability_status = 'dispatched' THEN resp.id END) AS dispatched_responders,
          COUNT(DISTINCT CASE WHEN ia.acceptance_status = 'pending' THEN ia.id END) AS pending_assignments
         FROM emergency_agencies ea
         LEFT JOIN responders resp ON resp.agency_id = ea.id
         LEFT JOIN users u ON u.id = resp.user_id
         LEFT JOIN incident_assignments ia ON ia.agency_id = ea.id AND ia.acceptance_status = 'pending'
         WHERE ea.is_active = 1
         GROUP BY ea.id
         ORDER BY ea.sort_order ASC`
      )
      .all();
  }

  res.json({
    kpis: {
      totalReports,
      activeEmergencies,
      pendingReports,
      dispatchedCount,
      resolvedCount,
      avgDispatchMinutes,
      avgResolutionMinutes,
    },
    byCategory: Array.from(byCategoryMap.values()).sort((a, b) => b.count - a.count),
    byBarangay: Array.from(byBarangayMap.values()).sort((a, b) => b.count - a.count),
    byPriority: Array.from(byPriorityMap.entries()).map(([priority, count]) => ({ priority, count })),
    responderWorkload,
    incidents: enrichedIncidents,
  });
});

incidentsRouter.get('/', (req, res) => {
  const db = getDb();
  const user = req.user!;
  const { status, categoryId, barangayId, priority, q } = req.query;

  const conditions: string[] = ['1=1'];
  const params: (string | number)[] = [];

  if (user.role === 'resident') {
    conditions.push('ei.reporter_user_id = ?');
    params.push(user.id);
  } else if (user.role === 'responder') {
    conditions.push(
      `EXISTS (SELECT 1 FROM incident_assignments ia WHERE ia.incident_id = ei.id AND ia.agency_id = ? AND ia.acceptance_status != 'reassigned')`
    );
    params.push(user.agencyId!);
  }

  if (typeof status === 'string' && status) {
    conditions.push('ei.current_status = ?');
    params.push(status);
  }
  if (typeof categoryId === 'string' && categoryId) {
    conditions.push('ei.category_id = ?');
    params.push(Number(categoryId));
  }
  if (typeof barangayId === 'string' && barangayId) {
    conditions.push('ei.barangay_id = ?');
    params.push(Number(barangayId));
  }
  if (typeof priority === 'string' && priority) {
    conditions.push('ei.priority = ?');
    params.push(priority);
  }
  if (typeof q === 'string' && q.trim()) {
    const like = `%${q.trim()}%`;
    conditions.push('(ei.reference_number LIKE ? OR ei.location_details LIKE ? OR ei.description LIKE ?)');
    params.push(like, like, like);
  }

  const rows = db
    .prepare(
      `SELECT
        ei.id, ei.reference_number, ei.category_id, ec.name AS category_name, ec.color AS category_color,
        ei.barangay_id, b.name AS barangay_name, ei.location_details, ei.latitude, ei.longitude,
        ei.affected_count, ei.priority, ei.current_status, ei.reported_at, ei.updated_at
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ei.reported_at DESC`
    )
    .all(...params);

  res.json({ incidents: rows });
});

incidentsRouter.get('/:id', (req, res) => {
  const incidentId = Number(req.params.id);
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    res.status(400).json({ error: 'Invalid incident ID.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const inc = db
    .prepare(
      `SELECT
        ei.*,
        ec.name AS category_name, ec.color AS category_color,
        b.name AS barangay_name, b.latitude AS barangay_lat, b.longitude AS barangay_lng
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ei.id = ?`
    )
    .get(incidentId) as Record<string, unknown> | undefined;

  if (!inc) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }

  // RA 10173 Access Control
  if (user.role === 'resident') {
    if (Number(inc.reporter_user_id) !== user.id) {
      res.status(403).json({ error: 'You are only authorized to view your own emergency reports.' });
      return;
    }
  } else if (user.role === 'responder') {
    if (!isAssignedToAgency(db, incidentId, user.agencyId)) {
      res.status(403).json({ error: 'This incident is not assigned to your agency.' });
      return;
    }
  }

  const assignments = db
    .prepare(
      `SELECT
        ia.*,
        ea.code AS agency_code,
        ea.name AS agency_name,
        ea.short_name AS agency_short_name,
        u.full_name AS responder_name
       FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id
       LEFT JOIN users u ON u.id = ia.responder_user_id
       WHERE ia.incident_id = ?
       ORDER BY ia.assigned_at ASC`
    )
    .all(incidentId);

  const history = db
    .prepare(
      `SELECT
        h.*,
        u.full_name AS changed_by_name,
        ea.short_name AS department_name
       FROM incident_status_history h
       LEFT JOIN users u ON u.id = h.changed_by_user_id
       LEFT JOIN emergency_agencies ea ON ea.id = h.department_agency_id
       WHERE h.incident_id = ?
       ORDER BY h.created_at ASC`
    )
    .all(incidentId);

  const attachments = db
    .prepare('SELECT id, original_name, stored_name, mime_type, size_bytes, uploaded_at FROM incident_attachments WHERE incident_id = ?')
    .all(incidentId);

  const communications =
    user.role === 'resident'
      ? []
      : db
          .prepare(
            `SELECT
              ic.*,
              u.full_name AS sender_name,
              r.name AS sender_role,
              ea.short_name AS agency_short_name
             FROM incident_communications ic
             JOIN users u ON u.id = ic.sender_user_id
             JOIN roles r ON r.id = u.role_id
             LEFT JOIN emergency_agencies ea ON ea.id = ic.sender_agency_id
             WHERE ic.incident_id = ?
             ORDER BY ic.created_at ASC`
          )
          .all(incidentId);

  // Strip tracking_pin_hash; expose caller details to authorized admin/assigned responder or reporter himself
  const { tracking_pin_hash: _omit, ...safeIncident } = inc;

  logAudit(db, {
    userId: user.id,
    action: 'INCIDENT_VIEWED',
    entityType: 'incident',
    entityId: incidentId,
    ipAddress: req.ip,
  });

  res.json({
    incident: {
      ...safeIncident,
      mapLatitude: inc.latitude ?? inc.barangay_lat,
      mapLongitude: inc.longitude ?? inc.barangay_lng,
      hasExactGps: inc.latitude !== null && inc.longitude !== null,
    },
    assignments,
    history,
    attachments,
    communications,
  });
});

incidentsRouter.post('/:id/accept', requireRole('responder', 'admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({
    agencyId: z.number().int().positive().optional(),
    remarks: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request body.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const targetAgencyId = user.role === 'responder' ? user.agencyId! : parsed.data.agencyId;
  if (!targetAgencyId) {
    res.status(400).json({ error: 'Agency ID is required.' });
    return;
  }

  const assignment = db
    .prepare(
      `SELECT ia.*, ea.short_name
       FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id
       WHERE ia.incident_id = ? AND ia.agency_id = ? AND ia.acceptance_status = 'pending'
       ORDER BY ia.id DESC LIMIT 1`
    )
    .get(incidentId, targetAgencyId) as (Record<string, unknown> & { id: number; short_name: string }) | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'No pending assignment found for this agency on this incident.' });
    return;
  }

  const incident = db.prepare('SELECT * FROM emergency_incidents WHERE id = ?').get(incidentId) as
    | Record<string, unknown>
    | undefined;
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }

  const now = nowManilaISO();
  withTransaction(db, () => {
    db.prepare(
      `UPDATE incident_assignments
       SET acceptance_status = 'accepted',
           responder_user_id = ?,
           responded_at = ?
       WHERE id = ?`
    ).run(user.id, now, assignment.id);

    const earlyStatuses = new Set(['Report Submitted', 'Under Verification', 'Assigned to Department']);
    const nextStatus = earlyStatuses.has(String(incident.current_status))
      ? 'Responder Accepted'
      : String(incident.current_status);

    db.prepare(`UPDATE emergency_incidents SET current_status = ?, updated_at = ? WHERE id = ?`).run(
      nextStatus,
      now,
      incidentId
    );

    db.prepare(
      `INSERT INTO incident_status_history
        (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      incidentId,
      'Responder Accepted',
      user.id,
      targetAgencyId,
      parsed.data.remarks || `${assignment.short_name} responder ${user.fullName} accepted the incident assignment.`,
      'Assignment confirmed by authorized responder.',
      now
    );

    if (user.role === 'responder') {
      db.prepare(`UPDATE responders SET availability_status = 'on_duty', updated_at = ? WHERE user_id = ?`).run(
        now,
        user.id
      );
    }

    createNotification(db, {
      roleTarget: 'admin',
      incidentId,
      type: 'assignment_accepted',
      title: `Accepted: ${String(incident.reference_number)}`,
      message: `${user.fullName} (${assignment.short_name}) accepted the assignment.`,
    });

    if (incident.reporter_user_id) {
      createNotification(db, {
        userId: Number(incident.reporter_user_id),
        incidentId,
        type: 'incident_update',
        title: `Responder Accepted (${String(incident.reference_number)})`,
        message: `${assignment.short_name} has accepted your emergency report and is preparing response.`,
      });
    }

    logAudit(db, {
      userId: user.id,
      action: 'ASSIGNMENT_ACCEPTED',
      entityType: 'incident',
      entityId: incidentId,
      details: { agencyId: targetAgencyId },
      ipAddress: req.ip,
    });
  });

  broadcastEvent(
    'incident_updated',
    { incidentId, referenceNumber: String(incident.reference_number), status: 'Responder Accepted' },
    { roles: ['admin', 'responder'] }
  );

  res.json({ message: 'Assignment accepted successfully.' });
});

incidentsRouter.post('/:id/decline', requireRole('responder', 'admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({
    reason: z.string().trim().min(5, 'Please provide a clear reason for declining (at least 5 characters).').max(500),
    agencyId: z.number().int().positive().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Decline reason is required.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const targetAgencyId = user.role === 'responder' ? user.agencyId! : parsed.data.agencyId;
  if (!targetAgencyId) {
    res.status(400).json({ error: 'Agency ID is required.' });
    return;
  }

  const assignment = db
    .prepare(
      `SELECT ia.*, ea.short_name
       FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id
       WHERE ia.incident_id = ? AND ia.agency_id = ? AND ia.acceptance_status IN ('pending', 'accepted')
       ORDER BY ia.id DESC LIMIT 1`
    )
    .get(incidentId, targetAgencyId) as (Record<string, unknown> & { id: number; short_name: string }) | undefined;

  if (!assignment) {
    res.status(404).json({ error: 'No active assignment found for this agency.' });
    return;
  }

  const incident = db.prepare('SELECT * FROM emergency_incidents WHERE id = ?').get(incidentId) as
    | Record<string, unknown>
    | undefined;
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }

  const now = nowManilaISO();
  withTransaction(db, () => {
    db.prepare(
      `UPDATE incident_assignments
       SET acceptance_status = 'declined',
           responder_user_id = ?,
           decline_reason = ?,
           responded_at = ?
       WHERE id = ?`
    ).run(user.id, parsed.data.reason, now, assignment.id);

    db.prepare(
      `INSERT INTO incident_status_history
        (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      incidentId,
      String(incident.current_status),
      user.id,
      targetAgencyId,
      `${assignment.short_name} declined assignment. Reason: ${parsed.data.reason}`,
      'Requires administrator review or reassignment.',
      now
    );

    createNotification(db, {
      roleTarget: 'admin',
      incidentId,
      type: 'assignment_declined',
      title: `DECLINED: ${String(incident.reference_number)} by ${assignment.short_name}`,
      message: `Reason: ${parsed.data.reason}. Please reassign promptly.`,
    });

    logAudit(db, {
      userId: user.id,
      action: 'ASSIGNMENT_DECLINED',
      entityType: 'incident',
      entityId: incidentId,
      details: { agencyId: targetAgencyId, reason: parsed.data.reason },
      ipAddress: req.ip,
    });
  });

  broadcastEvent(
    'incident_updated',
    { incidentId, referenceNumber: String(incident.reference_number), declinedBy: assignment.short_name },
    { roles: ['admin', 'responder'] }
  );

  res.json({ message: 'Assignment declined and administrator notified.' });
});

incidentsRouter.post('/:id/status', requireRole('responder', 'admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({
    status: z.enum(WORKFLOW_STATUSES),
    remarks: z.string().trim().max(1000).optional().default(''),
    actionsTaken: z.string().trim().max(1000).optional().default(''),
    priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid status update payload.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const incident = db.prepare('SELECT * FROM emergency_incidents WHERE id = ?').get(incidentId) as
    | Record<string, unknown>
    | undefined;
  if (!incident) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }

  if (user.role === 'responder' && !isAssignedToAgency(db, incidentId, user.agencyId)) {
    res.status(403).json({ error: 'Your agency is not actively assigned to this incident.' });
    return;
  }

  const { status, remarks, actionsTaken, priority } = parsed.data;
  if ((status === 'Resolved' || status === 'Closed') && !remarks.trim() && !actionsTaken.trim()) {
    res.status(400).json({ error: 'Please provide resolution remarks or actions taken before closing/resolving.' });
    return;
  }

  const now = nowManilaISO();
  withTransaction(db, () => {
    const sets: string[] = ['current_status = ?', 'updated_at = ?'];
    const values: (string | number | null)[] = [status, now];

    if (priority && user.role === 'admin') {
      sets.push('priority = ?');
      values.push(priority);
    }
    if (status === 'Under Verification' && !incident.verified_at) {
      sets.push('verified_at = ?');
      values.push(now);
    }
    if (status === 'Responder Dispatched' && !incident.dispatched_at) {
      sets.push('dispatched_at = ?');
      values.push(now);
    }
    if (status === 'Responder On Site' && !incident.arrived_at) {
      sets.push('arrived_at = ?');
      values.push(now);
    }
    if (status === 'Resolved' && !incident.resolved_at) {
      sets.push('resolved_at = ?');
      values.push(now);
    }
    if (status === 'Closed' && !incident.closed_at) {
      sets.push('closed_at = ?');
      values.push(now);
      if (!incident.resolved_at) {
        sets.push('resolved_at = ?');
        values.push(now);
      }
    }

    values.push(incidentId);
    db.prepare(`UPDATE emergency_incidents SET ${sets.join(', ')} WHERE id = ?`).run(...values);

    // Update assignment timestamps for the responder's agency
    if (user.agencyId) {
      if (status === 'Responder Dispatched') {
        db.prepare(
          `UPDATE incident_assignments SET dispatched_at = COALESCE(dispatched_at, ?)
           WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`
        ).run(now, incidentId, user.agencyId);
      } else if (status === 'Responder On Site') {
        db.prepare(
          `UPDATE incident_assignments SET arrived_at = COALESCE(arrived_at, ?)
           WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`
        ).run(now, incidentId, user.agencyId);
      } else if (status === 'Resolved' || status === 'Closed') {
        db.prepare(
          `UPDATE incident_assignments SET resolved_at = COALESCE(resolved_at, ?)
           WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`
        ).run(now, incidentId, user.agencyId);
      }
    }

    if (user.role === 'responder') {
      const nextAvail =
        status === 'Responder Dispatched' || status === 'Responder On Site' || status === 'Assistance in Progress'
          ? 'dispatched'
          : status === 'Resolved' || status === 'Closed'
            ? 'available'
            : null;
      if (nextAvail) {
        db.prepare('UPDATE responders SET availability_status = ?, updated_at = ? WHERE user_id = ?').run(
          nextAvail,
          now,
          user.id
        );
      }
    }

    db.prepare(
      `INSERT INTO incident_status_history
        (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(incidentId, status, user.id, user.agencyId ?? null, remarks || null, actionsTaken || null, now);

    createNotification(db, {
      roleTarget: 'admin',
      incidentId,
      type: 'status_changed',
      title: `Status: ${String(incident.reference_number)} → ${status}`,
      message: `${user.fullName} updated status to "${status}". ${remarks ? `Remarks: ${remarks}` : ''}`.trim(),
    });

    if (incident.reporter_user_id) {
      createNotification(db, {
        userId: Number(incident.reporter_user_id),
        incidentId,
        type: 'status_changed',
        title: `Update on ${String(incident.reference_number)}: ${status}`,
        message: remarks || `Your emergency report status is now: ${status}.`,
      });
    }

    logAudit(db, {
      userId: user.id,
      action: 'INCIDENT_STATUS_UPDATED',
      entityType: 'incident',
      entityId: incidentId,
      details: { status, remarks, actionsTaken },
      ipAddress: req.ip,
    });
  });

  broadcastEvent(
    'incident_updated',
    { incidentId, referenceNumber: String(incident.reference_number), status },
    { roles: ['admin', 'responder'] }
  );

  res.json({ message: `Incident status updated to "${status}".` });
});

incidentsRouter.post('/:id/assign', requireRole('responder', 'admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({
    agencyId: z.number().int().positive(),
    assignmentType: z.enum(['manual', 'backup_request']).default('manual'),
    replaceExisting: z.boolean().optional().default(false),
    notes: z.string().trim().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid agencyId is required.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  if (user.role === 'responder' && parsed.data.assignmentType !== 'backup_request') {
    res.status(403).json({ error: 'Responders may only request assistance from another agency.' });
    return;
  }

  const incident = db.prepare('SELECT * FROM emergency_incidents WHERE id = ?').get(incidentId) as
    | Record<string, unknown>
    | undefined;
  const agency = db.prepare('SELECT * FROM emergency_agencies WHERE id = ? AND is_active = 1').get(parsed.data.agencyId) as
    | { id: number; short_name: string }
    | undefined;

  if (!incident || !agency) {
    res.status(404).json({ error: 'Incident or target agency not found.' });
    return;
  }

  const now = nowManilaISO();
  withTransaction(db, () => {
    if (parsed.data.replaceExisting && user.role === 'admin') {
      db.prepare(
        `UPDATE incident_assignments SET acceptance_status = 'reassigned'
         WHERE incident_id = ? AND acceptance_status IN ('pending', 'declined')`
      ).run(incidentId);
    }

    db.prepare(
      `INSERT INTO incident_assignments
        (incident_id, agency_id, assigned_by_user_id, assignment_type, acceptance_status, notes, assigned_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?)`
    ).run(incidentId, agency.id, user.id, parsed.data.assignmentType, parsed.data.notes || null, now);

    if (String(incident.current_status) === 'Report Submitted' || String(incident.current_status) === 'Under Verification') {
      db.prepare(`UPDATE emergency_incidents SET current_status = 'Assigned to Department', updated_at = ? WHERE id = ?`).run(
        now,
        incidentId
      );
    }

    const actionText =
      parsed.data.assignmentType === 'backup_request'
        ? `${user.fullName} requested backup assistance from ${agency.short_name}.`
        : `Administrator ${user.fullName} assigned ${agency.short_name} to the incident.`;

    db.prepare(
      `INSERT INTO incident_status_history
        (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(incidentId, String(incident.current_status), user.id, agency.id, parsed.data.notes || actionText, actionText, now);

    createNotification(db, {
      agencyId: agency.id,
      incidentId,
      type: parsed.data.assignmentType === 'backup_request' ? 'backup_requested' : 'incident_assigned',
      title:
        parsed.data.assignmentType === 'backup_request'
          ? `Backup Request: ${String(incident.reference_number)}`
          : `Assigned: ${String(incident.reference_number)}`,
      message: `${actionText} Awaiting responder acceptance.`,
    });

    if (parsed.data.assignmentType === 'backup_request') {
      createNotification(db, {
        roleTarget: 'admin',
        incidentId,
        type: 'backup_requested',
        title: `Backup Requested (${String(incident.reference_number)})`,
        message: actionText,
      });
    }

    logAudit(db, {
      userId: user.id,
      action: parsed.data.assignmentType === 'backup_request' ? 'BACKUP_REQUESTED' : 'INCIDENT_ASSIGNED',
      entityType: 'incident',
      entityId: incidentId,
      details: { agencyId: agency.id, replaceExisting: parsed.data.replaceExisting },
      ipAddress: req.ip,
    });
  });

  broadcastEvent(
    'incident_updated',
    { incidentId, referenceNumber: String(incident.reference_number) },
    { roles: ['admin', 'responder'] }
  );

  res.status(201).json({ message: `${agency.short_name} has been assigned and notified.` });
});

incidentsRouter.post('/:id/communications', requireRole('responder', 'admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({
    message: z.string().trim().min(1, 'Message cannot be empty').max(1500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Message is required.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  if (user.role === 'responder' && !isAssignedToAgency(db, incidentId, user.agencyId)) {
    res.status(403).json({ error: 'Not authorized for this incident.' });
    return;
  }

  const now = nowManilaISO();
  const insert = db
    .prepare(
      `INSERT INTO incident_communications (incident_id, sender_user_id, sender_agency_id, message, is_internal, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    )
    .run(incidentId, user.id, user.agencyId ?? null, parsed.data.message, now);

  createNotification(db, {
    roleTarget: 'admin',
    incidentId,
    type: 'incident_message',
    title: `Incident Note from ${user.fullName}`,
    message: parsed.data.message.slice(0, 140),
  });

  broadcastEvent('incident_message', { incidentId, id: Number(insert.lastInsertRowid) }, { roles: ['admin', 'responder'] });

  res.status(201).json({ id: Number(insert.lastInsertRowid), createdAt: now });
});

incidentsRouter.patch('/:id/public-advisory', requireRole('admin'), (req, res) => {
  const incidentId = Number(req.params.id);
  const schema = z.object({ isPublicAdvisory: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payload.' });
    return;
  }

  const db = getDb();
  const now = nowManilaISO();
  db.prepare('UPDATE emergency_incidents SET is_public_advisory = ?, updated_at = ? WHERE id = ?').run(
    parsed.data.isPublicAdvisory ? 1 : 0,
    now,
    incidentId
  );
  res.json({ isPublicAdvisory: parsed.data.isPublicAdvisory });
});

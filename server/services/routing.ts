import type { DatabaseSync } from 'node:sqlite';
import { nowManilaISO } from '../config.js';
import { createNotification } from './notifications.js';
import { broadcastEvent } from './realtime.js';

export interface RoutingResult {
  assignedAgencies: Array<{
    assignmentId: number;
    agencyId: number;
    agencyCode: string;
    agencyShortName: string;
    isPrimary: boolean;
  }>;
}

/**
 * Automatically recommends and notifies agencies mapped to the emergency category.
 * Crucially, sets acceptance_status = 'pending' — never assumes acceptance until
 * an authorized responder explicitly accepts the assignment.
 */
export function applyAutoRouting(
  db: DatabaseSync,
  params: {
    incidentId: number;
    referenceNumber: string;
    categoryId: number;
    categoryName: string;
    barangayName: string;
    priority: string;
    assignedByUserId?: number | null;
  }
): RoutingResult {
  const now = nowManilaISO();
  const rules = db
    .prepare(
      `SELECT r.agency_id, r.is_primary, r.auto_notify, r.notes, a.code, a.short_name
       FROM category_routing_rules r
       JOIN emergency_agencies a ON a.id = r.agency_id
       WHERE r.category_id = ? AND a.is_active = 1
       ORDER BY r.is_primary DESC, a.sort_order ASC`
    )
    .all(params.categoryId) as Array<{
    agency_id: number;
    is_primary: number;
    auto_notify: number;
    notes: string | null;
    code: string;
    short_name: string;
  }>;

  const assignedAgencies: RoutingResult['assignedAgencies'] = [];

  if (rules.length === 0) {
    return { assignedAgencies };
  }

  const insertAssign = db.prepare(
    `INSERT INTO incident_assignments
      (incident_id, agency_id, assigned_by_user_id, assignment_type, acceptance_status, notes, assigned_at)
     VALUES (?, ?, ?, 'auto_recommended', 'pending', ?, ?)`
  );

  for (const rule of rules) {
    const res = insertAssign.run(
      params.incidentId,
      rule.agency_id,
      params.assignedByUserId ?? null,
      rule.notes || 'Auto-recommended based on emergency category routing rule',
      now
    );
    const assignmentId = Number(res.lastInsertRowid);
    assignedAgencies.push({
      assignmentId,
      agencyId: rule.agency_id,
      agencyCode: rule.code,
      agencyShortName: rule.short_name,
      isPrimary: Boolean(rule.is_primary),
    });

    if (rule.auto_notify) {
      createNotification(db, {
        agencyId: rule.agency_id,
        incidentId: params.incidentId,
        type: 'incident_assigned',
        title: `New ${params.categoryName} Incident (${params.referenceNumber})`,
        message: `Auto-routed to ${rule.short_name} for Brgy. ${params.barangayName}. Priority: ${params.priority.toUpperCase()}. Awaiting responder acceptance.`,
      });
    }
  }

  // Transition incident status to 'Assigned to Department' while clearly noting pending acceptance
  db.prepare(`UPDATE emergency_incidents SET current_status = 'Assigned to Department', updated_at = ? WHERE id = ?`).run(
    now,
    params.incidentId
  );

  const agencyNames = assignedAgencies.map((a) => a.agencyShortName).join(', ');
  db.prepare(
    `INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
     VALUES (?, 'Assigned to Department', ?, ?, ?, ?, ?)`
  ).run(
    params.incidentId,
    params.assignedByUserId ?? null,
    assignedAgencies[0]?.agencyId ?? null,
    `Auto-recommended department(s): ${agencyNames}. Pending responder confirmation.`,
    'System automated department routing and notification dispatched to agency queue.',
    now
  );

  return { assignedAgencies };
}

/**
 * Checks for pending assignments that exceeded the configurable unaccepted escalation threshold
 * and notifies Administrators for review / reassignment.
 */
export function checkUnacceptedEscalations(db: DatabaseSync): number {
  const settingRow = db
    .prepare(`SELECT value FROM system_settings WHERE key = 'unaccepted_escalation_minutes'`)
    .get() as { value: string } | undefined;

  const thresholdMinutes = Math.max(1, Number(settingRow?.value || 5));
  const now = nowManilaISO();
  const nowMs = new Date(now).getTime();

  const pendingAssignments = db
    .prepare(
      `SELECT
        ia.id AS assignment_id,
        ia.incident_id,
        ia.agency_id,
        ia.assigned_at,
        ei.reference_number,
        ei.priority,
        ec.name AS category_name,
        b.name AS barangay_name,
        ea.short_name AS agency_short_name
      FROM incident_assignments ia
      JOIN emergency_incidents ei ON ei.id = ia.incident_id
      JOIN emergency_categories ec ON ec.id = ei.category_id
      JOIN barangays b ON b.id = ei.barangay_id
      JOIN emergency_agencies ea ON ea.id = ia.agency_id
      WHERE ia.acceptance_status = 'pending'
        AND ia.escalation_notified_at IS NULL
        AND ei.current_status NOT IN ('Resolved', 'Closed')`
    )
    .all() as Array<{
    assignment_id: number;
    incident_id: number;
    agency_id: number;
    assigned_at: string;
    reference_number: string;
    priority: string;
    category_name: string;
    barangay_name: string;
    agency_short_name: string;
  }>;

  let escalated = 0;
  const markEscalated = db.prepare(`UPDATE incident_assignments SET escalation_notified_at = ? WHERE id = ?`);

  for (const row of pendingAssignments) {
    const assignedMs = new Date(row.assigned_at).getTime();
    const elapsedMinutes = (nowMs - assignedMs) / 60000;
    if (elapsedMinutes >= thresholdMinutes) {
      markEscalated.run(now, row.assignment_id);
      createNotification(db, {
        roleTarget: 'admin',
        incidentId: row.incident_id,
        type: 'escalation_unaccepted',
        title: `ESCALATION: Unaccepted Incident ${row.reference_number}`,
        message: `${row.agency_short_name} has not accepted ${row.category_name} in Brgy. ${row.barangay_name} after ${Math.floor(elapsedMinutes)} min. Review or reassign.`,
      });
      broadcastEvent(
        'incident_escalation',
        {
          incidentId: row.incident_id,
          referenceNumber: row.reference_number,
          agencyShortName: row.agency_short_name,
          elapsedMinutes: Math.floor(elapsedMinutes),
        },
        { roles: ['admin'] }
      );
      escalated += 1;
    }
  }

  return escalated;
}

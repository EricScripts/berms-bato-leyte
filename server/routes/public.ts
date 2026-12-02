import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { getManilaDateParts, nowManilaISO } from '../config.js';
import { optionalAuth } from '../middleware/auth.js';
import { incidentUpload } from '../middleware/upload.js';
import { generateIncidentReference, generateTrackingPin, hashSecret, verifySecret } from '../utils/crypto.js';
import { applyAutoRouting } from '../services/routing.js';
import { createNotification } from '../services/notifications.js';
import { broadcastEvent } from '../services/realtime.js';

export const publicRouter = Router();

publicRouter.get('/bootstrap', (_req, res) => {
  const db = getDb();
  const categories = db
    .prepare('SELECT * FROM emergency_categories WHERE is_active = 1 ORDER BY sort_order ASC')
    .all();
  const barangays = db
    .prepare('SELECT * FROM barangays WHERE is_active = 1 ORDER BY name ASC')
    .all();
  const agencies = db
    .prepare(
      `SELECT ea.*,
        ac.id AS contact_id,
        ac.label AS contact_label,
        ac.phone_number,
        ac.alt_phone_number,
        ac.contact_person,
        ac.is_placeholder
       FROM emergency_agencies ea
       LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1
       WHERE ea.is_active = 1
       ORDER BY ea.sort_order ASC`
    )
    .all();
  const announcements = db
    .prepare(
      `SELECT id, title, content, severity, created_at, updated_at
       FROM safety_announcements
       WHERE is_published = 1
       ORDER BY created_at DESC
       LIMIT 10`
    )
    .all();

  const settingsRows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const s of settingsRows) {
    settings[s.key] = s.value;
  }

  res.json({
    categories,
    barangays,
    agencies,
    announcements,
    settings: {
      allowAnonymousReports: settings.allow_anonymous_reports !== 'false',
      municipalityName: settings.municipality_name || 'Municipality of Bato',
      provinceName: settings.province_name || 'Province of Leyte',
      timezone: settings.timezone || 'Asia/Manila',
      nationalEmergencyHotline: settings.national_emergency_hotline || '911',
      smsProviderConfigured: settings.sms_provider_configured === 'true',
      emailProviderConfigured: settings.email_provider_configured === 'true',
    },
  });
});

publicRouter.get('/advisories', (_req, res) => {
  const db = getDb();
  const announcements = db
    .prepare(
      `SELECT id, title, content, severity, created_at
       FROM safety_announcements
       WHERE is_published = 1
       ORDER BY created_at DESC`
    )
    .all();

  // Only public community advisories, strictly NO caller PII
  const publicIncidents = db
    .prepare(
      `SELECT
        ei.reference_number,
        ec.name AS category_name,
        ec.color AS category_color,
        b.name AS barangay_name,
        ei.priority,
        ei.current_status,
        ei.reported_at
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ei.is_public_advisory = 1 AND ei.current_status != 'Closed'
       ORDER BY ei.reported_at DESC
       LIMIT 20`
    )
    .all();

  res.json({ announcements, publicIncidents });
});

const createIncidentSchema = z.object({
  categoryId: z.coerce.number().int().positive('Emergency category is required'),
  barangayId: z.coerce.number().int().positive('Barangay is required'),
  description: z.string().trim().min(5, 'Please describe the emergency (at least 5 characters)').max(2000),
  locationDetails: z.string().trim().min(3, 'Exact location or landmark is required').max(300),
  reporterName: z.string().trim().max(150).optional().nullable(),
  reporterPhone: z.string().trim().max(40).optional().nullable(),
  isAnonymous: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true' || v === '1'),
  latitude: z
    .union([z.coerce.number(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v))),
  longitude: z
    .union([z.coerce.number(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v))),
  affectedCount: z.coerce.number().int().min(1).max(10000).default(1),
  privacyConsent: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === 'true' || v === '1')
    .refine((v) => v === true, 'Data privacy acknowledgement is required.'),
});

publicRouter.post('/incidents', optionalAuth, incidentUpload.array('photos', 5), (req, res) => {
  const parsed = createIncidentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid emergency report fields.' });
    return;
  }

  const data = parsed.data;
  const db = getDb();

  const allowAnonRow = db
    .prepare(`SELECT value FROM system_settings WHERE key = 'allow_anonymous_reports'`)
    .get() as { value: string } | undefined;
  const allowAnonymous = allowAnonRow?.value !== 'false';

  if (data.isAnonymous && !allowAnonymous) {
    res.status(403).json({ error: 'Anonymous reporting is currently disabled by the system administrator.' });
    return;
  }

  if (!data.isAnonymous) {
    if (!data.reporterPhone || data.reporterPhone.trim().length < 7) {
      res.status(400).json({ error: 'Contact number is required unless submitting anonymously.' });
      return;
    }
  }

  const category = db
    .prepare('SELECT id, name, default_priority FROM emergency_categories WHERE id = ? AND is_active = 1')
    .get(data.categoryId) as { id: number; name: string; default_priority: string } | undefined;
  if (!category) {
    res.status(404).json({ error: 'Selected emergency category not found.' });
    return;
  }

  const barangay = db
    .prepare('SELECT id, name, latitude, longitude FROM barangays WHERE id = ? AND is_active = 1')
    .get(data.barangayId) as { id: number; name: string; latitude: number; longitude: number } | undefined;
  if (!barangay) {
    res.status(404).json({ error: 'Selected barangay not found.' });
    return;
  }

  const nowDate = new Date();
  const now = nowManilaISO(nowDate);
  const { year, month } = getManilaDateParts(nowDate);
  const trackingPin = generateTrackingPin();
  const trackingPinHash = hashSecret(trackingPin);

  // Use provided GPS coordinates or fall back to barangay center if absent?
  // Keep null if GPS wasn't provided, or store exact GPS if provided (map can display barangay marker with GPS flag).
  const files = (req.files as Express.Multer.File[] | undefined) || [];

  const created = withTransaction(db, () => {
    const countRow = db.prepare('SELECT COUNT(*) + 1 AS next_seq FROM emergency_incidents').get() as {
      next_seq: number;
    };
    const referenceNumber = generateIncidentReference(year, month, countRow.next_seq);

    const reporterName = data.isAnonymous
      ? 'Anonymous Reporter'
      : data.reporterName?.trim() || req.user?.fullName || 'Concerned Resident';
    const reporterPhone = data.isAnonymous
      ? data.reporterPhone?.trim() || null
      : data.reporterPhone?.trim() || req.user?.phone || null;

    const insertRes = db
      .prepare(
        `INSERT INTO emergency_incidents (
          reference_number, tracking_pin_hash, category_id, barangay_id,
          reporter_user_id, reporter_name, reporter_phone, is_anonymous,
          description, location_details, latitude, longitude, affected_count,
          priority, current_status, reported_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Report Submitted', ?, ?)`
      )
      .run(
        referenceNumber,
        trackingPinHash,
        category.id,
        barangay.id,
        req.user?.id ?? null,
        reporterName,
        reporterPhone,
        data.isAnonymous ? 1 : 0,
        data.description,
        data.locationDetails,
        data.latitude,
        data.longitude,
        data.affectedCount,
        category.default_priority,
        now,
        now
      );

    const incidentId = Number(insertRes.lastInsertRowid);

    // Record initial workflow status
    db.prepare(
      `INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, remarks, actions_taken, created_at)
       VALUES (?, 'Report Submitted', ?, ?, ?, ?)`
    ).run(
      incidentId,
      req.user?.id ?? null,
      'Emergency report received by BERMS.',
      `Submitted via ${req.user ? 'authenticated portal' : 'public emergency portal'}.`,
      now
    );

    // Save uploaded photos
    const attachStmt = db.prepare(
      `INSERT INTO incident_attachments (incident_id, original_name, stored_name, mime_type, size_bytes, uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const f of files) {
      attachStmt.run(incidentId, f.originalname, f.filename, f.mimetype, f.size, now);
    }

    // Apply configurable department routing
    const routing = applyAutoRouting(db, {
      incidentId,
      referenceNumber,
      categoryId: category.id,
      categoryName: category.name,
      barangayName: barangay.name,
      priority: category.default_priority,
      assignedByUserId: req.user?.id ?? null,
    });

    // Notify Administrators
    createNotification(db, {
      roleTarget: 'admin',
      incidentId,
      type: 'new_incident',
      title: `New Emergency: ${category.name} (${referenceNumber})`,
      message: `Reported in Brgy. ${barangay.name} (${data.locationDetails}). Recommended agencies: ${
        routing.assignedAgencies.map((a) => a.agencyShortName).join(', ') || 'None mapped'
      }.`,
    });

    if (req.user) {
      createNotification(db, {
        userId: req.user.id,
        incidentId,
        type: 'report_submitted',
        title: `Report ${referenceNumber} Received`,
        message: `Your ${category.name} report has been forwarded to ${
          routing.assignedAgencies.map((a) => a.agencyShortName).join(', ') || 'BERMS Operations'
        }.`,
      });
    }

    broadcastEvent(
      'incident_created',
      {
        incidentId,
        referenceNumber,
        categoryName: category.name,
        barangayName: barangay.name,
        priority: category.default_priority,
        currentStatus: 'Assigned to Department',
        reportedAt: now,
      },
      { roles: ['admin', 'responder'] }
    );

    return {
      incidentId,
      referenceNumber,
      assignedAgencies: routing.assignedAgencies,
    };
  });

  // Fetch contact info for assigned agencies to show on confirmation page
  const agencyIds = created.assignedAgencies.map((a) => a.agencyId);
  let agencyContacts: unknown[] = [];
  if (agencyIds.length > 0) {
    const placeholders = agencyIds.map(() => '?').join(',');
    agencyContacts = db
      .prepare(
        `SELECT ea.id, ea.code, ea.name, ea.short_name, ac.phone_number, ac.alt_phone_number, ac.is_placeholder
         FROM emergency_agencies ea
         LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1
         WHERE ea.id IN (${placeholders})`
      )
      .all(...agencyIds);
  }

  res.status(201).json({
    id: created.incidentId,
    referenceNumber: created.referenceNumber,
    trackingPin,
    currentStatus: created.assignedAgencies.length > 0 ? 'Assigned to Department' : 'Report Submitted',
    reportedAt: now,
    categoryName: category.name,
    barangayName: barangay.name,
    assignedAgencies: created.assignedAgencies,
    agencyContacts,
    message:
      'Emergency report saved. Save your Incident Reference Number and 6-digit Verification PIN to track updates.',
  });
});

const trackSchema = z.object({
  referenceNumber: z.string().trim().min(5),
  trackingPin: z.string().trim().optional(),
  phoneLast4: z.string().trim().optional(),
});

publicRouter.post('/incidents/track', optionalAuth, (req, res) => {
  const parsed = trackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Incident reference number is required.' });
    return;
  }

  const db = getDb();
  const inc = db
    .prepare(
      `SELECT
        ei.*,
        ec.name AS category_name,
        ec.color AS category_color,
        b.name AS barangay_name
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE UPPER(ei.reference_number) = UPPER(?)`
    )
    .get(parsed.data.referenceNumber) as Record<string, unknown> | undefined;

  if (!inc) {
    res.status(404).json({ error: 'No incident found with that reference number.' });
    return;
  }

  const isOwner = req.user && inc.reporter_user_id && Number(inc.reporter_user_id) === req.user.id;
  const isStaff = req.user && (req.user.role === 'admin' || req.user.role === 'responder');

  let verified = Boolean(isOwner || isStaff);
  if (!verified && parsed.data.trackingPin) {
    verified = verifySecret(parsed.data.trackingPin, String(inc.tracking_pin_hash));
  }
  if (!verified && parsed.data.phoneLast4 && inc.reporter_phone) {
    const cleanPhone = String(inc.reporter_phone).replace(/\D/g, '');
    const cleanLast4 = parsed.data.phoneLast4.replace(/\D/g, '');
    if (cleanLast4.length === 4 && cleanPhone.endsWith(cleanLast4)) {
      verified = true;
    }
  }

  if (!verified) {
    res.status(403).json({
      error:
        'Verification failed. Please enter the 6-digit Tracking PIN provided when you submitted the report, or the last 4 digits of the registered contact number.',
    });
    return;
  }

  const assignments = db
    .prepare(
      `SELECT
        ia.id, ia.agency_id, ea.code AS agency_code, ea.short_name AS agency_short_name,
        ia.assignment_type, ia.acceptance_status, ia.assigned_at, ia.responded_at, ia.dispatched_at, ia.arrived_at, ia.resolved_at
       FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id
       WHERE ia.incident_id = ?
       ORDER BY ia.assigned_at ASC`
    )
    .all(Number(inc.id));

  const history = db
    .prepare(
      `SELECT
        h.id, h.status, h.remarks, h.actions_taken, h.created_at,
        ea.short_name AS department_name
       FROM incident_status_history h
       LEFT JOIN emergency_agencies ea ON ea.id = h.department_agency_id
       WHERE h.incident_id = ?
       ORDER BY h.created_at ASC`
    )
    .all(Number(inc.id));

  res.json({
    incident: {
      id: Number(inc.id),
      referenceNumber: String(inc.reference_number),
      categoryName: String(inc.category_name),
      categoryColor: String(inc.category_color),
      barangayName: String(inc.barangay_name),
      locationDetails: String(inc.location_details),
      description: String(inc.description),
      affectedCount: Number(inc.affected_count),
      priority: String(inc.priority),
      currentStatus: String(inc.current_status),
      reportedAt: String(inc.reported_at),
      dispatchedAt: inc.dispatched_at ? String(inc.dispatched_at) : null,
      arrivedAt: inc.arrived_at ? String(inc.arrived_at) : null,
      resolvedAt: inc.resolved_at ? String(inc.resolved_at) : null,
      closedAt: inc.closed_at ? String(inc.closed_at) : null,
    },
    assignments,
    history,
  });
});

const callLogSchema = z.object({
  agencyId: z.number().int().positive(),
  callerName: z.string().trim().max(150).optional().nullable(),
  callerPhone: z.string().trim().max(40).optional().nullable(),
  incidentReference: z.string().trim().max(40).optional().nullable(),
  channel: z.enum(['tel_link_initiated', 'desktop_number_copied', 'manual_log']),
  notes: z.string().trim().max(500).optional().nullable(),
});

publicRouter.post('/calls', optionalAuth, (req, res) => {
  const parsed = callLogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid call activity payload.' });
    return;
  }

  const data = parsed.data;
  // Manual call log entries should only be created by authenticated personnel
  if (data.channel === 'manual_log' && (!req.user || req.user.role === 'resident')) {
    res.status(403).json({ error: 'Only authorized responders or administrators can record manual call logs.' });
    return;
  }

  const db = getDb();
  const agency = db.prepare('SELECT id, short_name FROM emergency_agencies WHERE id = ?').get(data.agencyId) as
    | { id: number; short_name: string }
    | undefined;
  if (!agency) {
    res.status(404).json({ error: 'Agency not found.' });
    return;
  }

  const now = nowManilaISO();
  const insert = db
    .prepare(
      `INSERT INTO call_activity_records
        (agency_id, caller_user_id, caller_name, caller_phone, incident_reference, channel, notes, logged_by_user_id, called_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.agencyId,
      req.user?.id ?? null,
      data.callerName || req.user?.fullName || null,
      data.callerPhone || req.user?.phone || null,
      data.incidentReference || null,
      data.channel,
      data.notes || null,
      req.user?.id ?? null,
      now
    );

  res.status(201).json({
    id: Number(insert.lastInsertRowid),
    agencyShortName: agency.short_name,
    channel: data.channel,
    calledAt: now,
  });
});

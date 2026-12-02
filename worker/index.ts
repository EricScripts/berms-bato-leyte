import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { D1Database, Fetcher } from '@cloudflare/workers-types';
import {
  WORKFLOW_STATUSES,
  arrayBufferToBase64,
  base64ToUint8Array,
  generateIncidentReference,
  generateToken,
  generateTrackingPin,
  getManilaDateParts,
  hashSecret,
  hashToken,
  nowManilaISO,
  verifySecret,
} from './utils';
import { compileD1ReportData } from './reports';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SESSION_SECRET?: string;
  BERMS_ADMIN_EMAIL?: string;
  BERMS_ADMIN_PASSWORD?: string;
  BERMS_ADMIN_NAME?: string;
}

interface AuthUser {
  id: number;
  role: 'resident' | 'responder' | 'admin';
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  agencyId: number | null;
  agencyCode: string | null;
  agencyShortName: string | null;
  isResponderApproved: boolean;
  availabilityStatus: string | null;
}

type AppVars = {
  user: AuthUser | null;
  sessionToken: string | null;
};

const app = new Hono<{ Bindings: Env; Variables: AppVars }>();

async function ensureBootstrapAdmin(db: D1Database, env: Env): Promise<void> {
  if (!env.BERMS_ADMIN_EMAIL || !env.BERMS_ADMIN_PASSWORD) return;
  const row = await db
    .prepare(`SELECT COUNT(*) as cnt FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin'`)
    .first<{ cnt: number }>();
  if (row && Number(row.cnt) > 0) return;

  const adminRole = await db.prepare(`SELECT id FROM roles WHERE name = 'admin'`).first<{ id: number }>();
  if (!adminRole) return;

  const now = nowManilaISO();
  const pwHash = await hashSecret(env.BERMS_ADMIN_PASSWORD);
  await db
    .prepare(
      `INSERT OR IGNORE INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, 'active', ?, ?, ?)`
    )
    .bind(
      adminRole.id,
      env.BERMS_ADMIN_NAME || 'BERMS System Administrator',
      env.BERMS_ADMIN_EMAIL.toLowerCase(),
      pwHash,
      now,
      now,
      now
    )
    .run();
}

async function resolveUser(db: D1Database, rawToken: string | undefined | null): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const tokenHash = await hashToken(rawToken);
  const now = nowManilaISO();
  const row = await db
    .prepare(
      `SELECT u.id, r.name AS role, u.full_name, u.email, u.phone, u.status, s.expires_at,
              resp.agency_id, resp.is_approved, resp.availability_status,
              ea.code AS agency_code, ea.short_name AS agency_short_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN responders resp ON resp.user_id = u.id
       LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<Record<string, unknown>>();

  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= new Date(now).getTime()) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }

  return {
    id: Number(row.id),
    role: row.role as AuthUser['role'],
    fullName: String(row.full_name),
    email: String(row.email),
    phone: row.phone ? String(row.phone) : null,
    status: String(row.status),
    agencyId: row.agency_id ? Number(row.agency_id) : null,
    agencyCode: row.agency_code ? String(row.agency_code) : null,
    agencyShortName: row.agency_short_name ? String(row.agency_short_name) : null,
    isResponderApproved: Boolean(row.is_approved),
    availabilityStatus: row.availability_status ? String(row.availability_status) : null,
  };
}

async function logAudit(
  db: D1Database,
  params: {
    userId?: number | null;
    action: string;
    entityType: string;
    entityId?: string | number | null;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      params.userId ?? null,
      params.action,
      params.entityType,
      params.entityId != null ? String(params.entityId) : null,
      params.details ? JSON.stringify(params.details) : null,
      params.ipAddress ?? null,
      nowManilaISO()
    )
    .run();
}

async function createNotification(
  db: D1Database,
  input: {
    userId?: number | null;
    agencyId?: number | null;
    roleTarget?: 'resident' | 'responder' | 'admin' | 'all' | null;
    incidentId?: number | null;
    type: string;
    title: string;
    message: string;
  }
) {
  await db
    .prepare(
      `INSERT INTO notifications (user_id, agency_id, role_target, incident_id, type, title, message, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .bind(
      input.userId ?? null,
      input.agencyId ?? null,
      input.roleTarget ?? null,
      input.incidentId ?? null,
      input.type,
      input.title,
      input.message,
      nowManilaISO()
    )
    .run();
}

// Session resolution middleware for /api/*
app.use('/api/*', async (c, next) => {
  await ensureBootstrapAdmin(c.env.DB, c.env);
  const cookieToken = getCookie(c, 'berms_session');
  const authHeader = c.req.header('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const queryToken = c.req.query('token') || null;
  const rawToken = cookieToken || bearerToken || queryToken;
  const user = await resolveUser(c.env.DB, rawToken);
  c.set('user', user && user.status === 'active' ? user : null);
  c.set('sessionToken', rawToken);
  await next();
});

function requireUser(c: any, roles?: AuthUser['role'][]): AuthUser | Response {
  const user = c.get('user') as AuthUser | null;
  if (!user) return c.json({ error: 'Authentication required.' }, 401);
  if (roles && !roles.includes(user.role)) return c.json({ error: 'Permission denied.' }, 403);
  if (user.role === 'responder' && !user.isResponderApproved) {
    return c.json({ error: 'Responder account is pending administrator approval.' }, 403);
  }
  return user;
}

// Health
app.get('/api/health', (c) =>
  c.json({ status: 'ok', service: 'BERMS Bato, Leyte API (Cloudflare Workers + D1)', timezone: 'Asia/Manila' })
);

// Serve uploaded photos stored in D1
app.get('/uploads/incidents/:storedName', async (c) => {
  const storedName = c.req.param('storedName');
  const row = await c.env.DB.prepare('SELECT mime_type, data_base64 FROM incident_attachments WHERE stored_name = ?')
    .bind(storedName)
    .first<{ mime_type: string; data_base64: string | null }>();
  if (!row || !row.data_base64) return c.notFound();
  const bytes = base64ToUint8Array(row.data_base64);
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'Content-Type': row.mime_type,
      'Cache-Control': 'public, max-age=86400',
    },
  });
});

// ==================== PUBLIC ROUTES ====================

app.get('/api/public/bootstrap', async (c) => {
  const db = c.env.DB;
  const [cats, brgys, ags, anns, sets] = await Promise.all([
    db.prepare('SELECT * FROM emergency_categories WHERE is_active = 1 ORDER BY sort_order ASC').all(),
    db.prepare('SELECT * FROM barangays WHERE is_active = 1 ORDER BY name ASC').all(),
    db
      .prepare(
        `SELECT ea.*, ac.id AS contact_id, ac.label AS contact_label, ac.phone_number,
                ac.alt_phone_number, ac.contact_person, ac.is_placeholder
         FROM emergency_agencies ea
         LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1
         WHERE ea.is_active = 1
         ORDER BY ea.sort_order ASC`
      )
      .all(),
    db
      .prepare('SELECT id, title, content, severity, created_at, updated_at FROM safety_announcements WHERE is_published = 1 ORDER BY created_at DESC LIMIT 10')
      .all(),
    db.prepare('SELECT key, value FROM system_settings').all<{ key: string; value: string }>(),
  ]);

  const settings: Record<string, string> = {};
  for (const s of sets.results || []) settings[s.key] = s.value;

  return c.json({
    categories: cats.results || [],
    barangays: brgys.results || [],
    agencies: ags.results || [],
    announcements: anns.results || [],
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

app.get('/api/public/advisories', async (c) => {
  const db = c.env.DB;
  const [anns, pubs] = await Promise.all([
    db
      .prepare('SELECT id, title, content, severity, created_at FROM safety_announcements WHERE is_published = 1 ORDER BY created_at DESC')
      .all(),
    db
      .prepare(
        `SELECT ei.reference_number, ec.name AS category_name, ec.color AS category_color,
                b.name AS barangay_name, ei.priority, ei.current_status, ei.reported_at
         FROM emergency_incidents ei
         JOIN emergency_categories ec ON ec.id = ei.category_id
         JOIN barangays b ON b.id = ei.barangay_id
         WHERE ei.is_public_advisory = 1 AND ei.current_status != 'Closed'
         ORDER BY ei.reported_at DESC LIMIT 20`
      )
      .all(),
  ]);
  return c.json({ announcements: anns.results || [], publicIncidents: pubs.results || [] });
});

app.post('/api/public/incidents', async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const form = await c.req.formData();

  const categoryId = Number(form.get('categoryId'));
  const barangayId = Number(form.get('barangayId'));
  const description = String(form.get('description') || '').trim();
  const locationDetails = String(form.get('locationDetails') || '').trim();
  const reporterNameInput = String(form.get('reporterName') || '').trim();
  const reporterPhoneInput = String(form.get('reporterPhone') || '').trim();
  const isAnonymous = String(form.get('isAnonymous')) === 'true' || String(form.get('isAnonymous')) === '1';
  const latRaw = form.get('latitude');
  const lngRaw = form.get('longitude');
  const latitude = latRaw && !Number.isNaN(Number(latRaw)) ? Number(latRaw) : null;
  const longitude = lngRaw && !Number.isNaN(Number(lngRaw)) ? Number(lngRaw) : null;
  const affectedCount = Math.max(1, Number(form.get('affectedCount') || 1));
  const privacyConsent = String(form.get('privacyConsent')) === 'true' || String(form.get('privacyConsent')) === '1';

  if (!categoryId || !barangayId || description.length < 5 || locationDetails.length < 3) {
    return c.json({ error: 'Please complete all required emergency details.' }, 400);
  }
  if (!privacyConsent) return c.json({ error: 'Data privacy acknowledgement is required.' }, 400);

  const allowRow = await db
    .prepare(`SELECT value FROM system_settings WHERE key = 'allow_anonymous_reports'`)
    .first<{ value: string }>();
  if (isAnonymous && allowRow?.value === 'false') {
    return c.json({ error: 'Anonymous reporting is disabled by the administrator.' }, 403);
  }
  if (!isAnonymous && reporterPhoneInput.length < 7 && !user?.phone) {
    return c.json({ error: 'Contact number is required unless submitting anonymously.' }, 400);
  }

  const category = await db
    .prepare('SELECT id, name, default_priority FROM emergency_categories WHERE id = ? AND is_active = 1')
    .bind(categoryId)
    .first<{ id: number; name: string; default_priority: string }>();
  const barangay = await db
    .prepare('SELECT id, name FROM barangays WHERE id = ? AND is_active = 1')
    .bind(barangayId)
    .first<{ id: number; name: string }>();

  if (!category || !barangay) return c.json({ error: 'Invalid category or barangay.' }, 404);

  const nowDate = new Date();
  const now = nowManilaISO(nowDate);
  const { year, month } = getManilaDateParts(nowDate);
  const trackingPin = generateTrackingPin();
  const trackingPinHash = await hashSecret(trackingPin);
  const cntRow = await db.prepare('SELECT COUNT(*) + 1 AS next_seq FROM emergency_incidents').first<{ next_seq: number }>();
  const referenceNumber = generateIncidentReference(year, month, Number(cntRow?.next_seq || 1));

  const reporterName = isAnonymous ? 'Anonymous Reporter' : reporterNameInput || user?.fullName || 'Concerned Resident';
  const reporterPhone = isAnonymous ? reporterPhoneInput || null : reporterPhoneInput || user?.phone || null;

  const ins = await db
    .prepare(
      `INSERT INTO emergency_incidents (
        reference_number, tracking_pin_hash, category_id, barangay_id,
        reporter_user_id, reporter_name, reporter_phone, is_anonymous,
        description, location_details, latitude, longitude, affected_count,
        priority, current_status, reported_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Report Submitted', ?, ?)`
    )
    .bind(
      referenceNumber,
      trackingPinHash,
      category.id,
      barangay.id,
      user?.id ?? null,
      reporterName,
      reporterPhone,
      isAnonymous ? 1 : 0,
      description,
      locationDetails,
      latitude,
      longitude,
      affectedCount,
      category.default_priority,
      now,
      now
    )
    .run();

  const incidentId = Number(ins.meta.last_row_id);

  await db
    .prepare(
      `INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, remarks, actions_taken, created_at)
       VALUES (?, 'Report Submitted', ?, ?, ?, ?)`
    )
    .bind(
      incidentId,
      user?.id ?? null,
      'Emergency report received by BERMS.',
      `Submitted via ${user ? 'authenticated portal' : 'public emergency portal'}.`,
      now
    )
    .run();

  // Save uploaded photo evidence (max 5 files, up to 2MB each)
  const files = form.getAll('photos');
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  let savedCount = 0;
  for (const item of files) {
    if (savedCount >= 5) break;
    if (item && typeof item === 'object' && 'arrayBuffer' in item) {
      const f = item as unknown as File;
      if (!allowedMimes.has(f.type)) continue;
      if (f.size > 2 * 1024 * 1024) {
        return c.json({ error: 'Each uploaded image must be 2 MB or smaller.' }, 400);
      }
      const ext = f.type === 'image/png' ? '.png' : f.type === 'image/webp' ? '.webp' : '.jpg';
      const storedName = `${Date.now()}-${generateToken().slice(0, 12)}${ext}`;
      const b64 = arrayBufferToBase64(await f.arrayBuffer());
      await db
        .prepare(
          `INSERT INTO incident_attachments (incident_id, original_name, stored_name, mime_type, size_bytes, data_base64, uploaded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(incidentId, f.name || 'photo' + ext, storedName, f.type, f.size, b64, now)
        .run();
      savedCount++;
    }
  }

  // Apply auto-routing
  const rulesRes = await db
    .prepare(
      `SELECT r.agency_id, r.is_primary, r.auto_notify, r.notes, a.code, a.short_name
       FROM category_routing_rules r
       JOIN emergency_agencies a ON a.id = r.agency_id
       WHERE r.category_id = ? AND a.is_active = 1
       ORDER BY r.is_primary DESC, a.sort_order ASC`
    )
    .bind(category.id)
    .all<{ agency_id: number; is_primary: number; auto_notify: number; notes: string | null; code: string; short_name: string }>();

  const assignedAgencies: Array<{ agencyId: number; agencyCode: string; agencyShortName: string; isPrimary: boolean }> = [];
  for (const r of rulesRes.results || []) {
    await db
      .prepare(
        `INSERT INTO incident_assignments (incident_id, agency_id, assigned_by_user_id, assignment_type, acceptance_status, notes, assigned_at)
         VALUES (?, ?, ?, 'auto_recommended', 'pending', ?, ?)`
      )
      .bind(incidentId, r.agency_id, user?.id ?? null, r.notes || 'Auto-recommended based on category', now)
      .run();
    assignedAgencies.push({
      agencyId: r.agency_id,
      agencyCode: r.code,
      agencyShortName: r.short_name,
      isPrimary: Boolean(r.is_primary),
    });
    if (r.auto_notify) {
      await createNotification(db, {
        agencyId: r.agency_id,
        incidentId,
        type: 'incident_assigned',
        title: `New ${category.name} Incident (${referenceNumber})`,
        message: `Auto-routed to ${r.short_name} for Brgy. ${barangay.name}. Awaiting responder acceptance.`,
      });
    }
  }

  if (assignedAgencies.length > 0) {
    await db
      .prepare(`UPDATE emergency_incidents SET current_status = 'Assigned to Department', updated_at = ? WHERE id = ?`)
      .bind(now, incidentId)
      .run();
    await db
      .prepare(
        `INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at)
         VALUES (?, 'Assigned to Department', ?, ?, ?, ?, ?)`
      )
      .bind(
        incidentId,
        user?.id ?? null,
        assignedAgencies[0].agencyId,
        `Auto-recommended department(s): ${assignedAgencies.map((a) => a.agencyShortName).join(', ')}. Pending responder confirmation.`,
        'System automated department routing and notification dispatched.',
        now
      )
      .run();
  }

  await createNotification(db, {
    roleTarget: 'admin',
    incidentId,
    type: 'new_incident',
    title: `New Emergency: ${category.name} (${referenceNumber})`,
    message: `Reported in Brgy. ${barangay.name} (${locationDetails}).`,
  });

  let agencyContacts: unknown[] = [];
  if (assignedAgencies.length > 0) {
    const ids = assignedAgencies.map((a) => a.agencyId);
    const placeholders = ids.map(() => '?').join(',');
    const cRes = await db
      .prepare(
        `SELECT ea.id, ea.code, ea.name, ea.short_name, ac.phone_number, ac.alt_phone_number, ac.is_placeholder
         FROM emergency_agencies ea
         LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1
         WHERE ea.id IN (${placeholders})`
      )
      .bind(...ids)
      .all();
    agencyContacts = cRes.results || [];
  }

  return c.json(
    {
      id: incidentId,
      referenceNumber,
      trackingPin,
      currentStatus: assignedAgencies.length > 0 ? 'Assigned to Department' : 'Report Submitted',
      reportedAt: now,
      categoryName: category.name,
      barangayName: barangay.name,
      assignedAgencies,
      agencyContacts,
    },
    201
  );
});

app.post('/api/public/incidents/track', async (c) => {
  const body = await c.req.json<{ referenceNumber?: string; trackingPin?: string; phoneLast4?: string }>();
  if (!body.referenceNumber) return c.json({ error: 'Incident reference number is required.' }, 400);

  const db = c.env.DB;
  const user = c.get('user');
  const inc = await db
    .prepare(
      `SELECT ei.*, ec.name AS category_name, ec.color AS category_color, b.name AS barangay_name
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE UPPER(ei.reference_number) = UPPER(?)`
    )
    .bind(body.referenceNumber.trim())
    .first<Record<string, unknown>>();

  if (!inc) return c.json({ error: 'No incident found with that reference number.' }, 404);

  const isOwner = user && inc.reporter_user_id && Number(inc.reporter_user_id) === user.id;
  const isStaff = user && (user.role === 'admin' || user.role === 'responder');
  let verified = Boolean(isOwner || isStaff);

  if (!verified && body.trackingPin) {
    verified = await verifySecret(body.trackingPin.trim(), String(inc.tracking_pin_hash));
  }
  if (!verified && body.phoneLast4 && inc.reporter_phone) {
    const cleanPhone = String(inc.reporter_phone).replace(/\D/g, '');
    const cleanLast4 = body.phoneLast4.replace(/\D/g, '');
    if (cleanLast4.length === 4 && cleanPhone.endsWith(cleanLast4)) verified = true;
  }

  if (!verified) {
    return c.json({ error: 'Verification failed. Enter your 6-digit Tracking PIN or last 4 digits of your contact number.' }, 403);
  }

  const [assigns, hist] = await Promise.all([
    db
      .prepare(
        `SELECT ia.id, ia.agency_id, ea.code AS agency_code, ea.short_name AS agency_short_name,
                ia.assignment_type, ia.acceptance_status, ia.assigned_at, ia.responded_at
         FROM incident_assignments ia
         JOIN emergency_agencies ea ON ea.id = ia.agency_id
         WHERE ia.incident_id = ? ORDER BY ia.assigned_at ASC`
      )
      .bind(Number(inc.id))
      .all(),
    db
      .prepare(
        `SELECT h.id, h.status, h.remarks, h.actions_taken, h.created_at, ea.short_name AS department_name
         FROM incident_status_history h
         LEFT JOIN emergency_agencies ea ON ea.id = h.department_agency_id
         WHERE h.incident_id = ? ORDER BY h.created_at ASC`
      )
      .bind(Number(inc.id))
      .all(),
  ]);

  return c.json({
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
    assignments: assigns.results || [],
    history: hist.results || [],
  });
});

app.post('/api/public/calls', async (c) => {
  const body = await c.req.json<{
    agencyId: number;
    callerName?: string | null;
    callerPhone?: string | null;
    incidentReference?: string | null;
    channel: 'tel_link_initiated' | 'desktop_number_copied' | 'manual_log';
    notes?: string | null;
  }>();
  const user = c.get('user');
  if (body.channel === 'manual_log' && (!user || user.role === 'resident')) {
    return c.json({ error: 'Only responders or administrators can record manual call logs.' }, 403);
  }
  const db = c.env.DB;
  const ag = await db.prepare('SELECT id, short_name FROM emergency_agencies WHERE id = ?').bind(body.agencyId).first<{ id: number; short_name: string }>();
  if (!ag) return c.json({ error: 'Agency not found.' }, 404);
  const now = nowManilaISO();
  const ins = await db
    .prepare(
      `INSERT INTO call_activity_records (agency_id, caller_user_id, caller_name, caller_phone, incident_reference, channel, notes, logged_by_user_id, called_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      body.agencyId,
      user?.id ?? null,
      body.callerName || user?.fullName || null,
      body.callerPhone || user?.phone || null,
      body.incidentReference || null,
      body.channel,
      body.notes || null,
      user?.id ?? null,
      now
    )
    .run();

  return c.json({ id: Number(ins.meta.last_row_id), agencyShortName: ag.short_name, calledAt: now }, 201);
});

// ==================== AUTH ROUTES ====================

app.post('/api/auth/register', async (c) => {
  const body = await c.req.json<Record<string, any>>();
  const role = body.role === 'responder' ? 'responder' : 'resident';
  const fullName = String(body.fullName || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const password = String(body.password || '');

  if (fullName.length < 2 || !email.includes('@') || phone.length < 7 || password.length < 8 || !body.privacyConsent) {
    return c.json({ error: 'Please complete all required fields and accept the privacy notice.' }, 400);
  }

  const db = c.env.DB;
  const exists = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (exists) return c.json({ error: 'An account with this email already exists.' }, 409);

  if (role === 'responder' && !body.agencyId) {
    return c.json({ error: 'Responders must select their emergency response agency.' }, 400);
  }

  const roleRow = await db.prepare('SELECT id FROM roles WHERE name = ?').bind(role).first<{ id: number }>();
  if (!roleRow) return c.json({ error: 'System role missing.' }, 500);

  const now = nowManilaISO();
  const pwHash = await hashSecret(password);
  const initialStatus = role === 'responder' ? 'pending' : 'active';

  const uRes = await db
    .prepare(
      `INSERT INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(roleRow.id, fullName, email, phone, pwHash, initialStatus, now, now, now)
    .run();
  const userId = Number(uRes.meta.last_row_id);

  if (role === 'resident') {
    await db
      .prepare('INSERT INTO residents (user_id, barangay_id, address_details, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, body.barangayId ?? null, body.addressDetails ?? null, now, now)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO responders (user_id, agency_id, badge_number, position_title, availability_status, is_approved, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'available', 0, ?, ?)`
      )
      .bind(userId, Number(body.agencyId), body.badgeNumber ?? null, body.positionTitle ?? null, now, now)
      .run();
  }

  await logAudit(db, { userId, action: 'USER_REGISTERED', entityType: 'user', entityId: userId, details: { role } });

  if (role === 'responder') {
    return c.json(
      {
        message: 'Responder registration submitted. An administrator must approve your account before you can sign in.',
        requiresApproval: true,
        userId,
      },
      201
    );
  }

  const rawToken = generateToken();
  const tokenHash = await hashToken(rawToken);
  const expiresAt = nowManilaISO(new Date(Date.now() + 24 * 3600 * 1000));
  await db
    .prepare('INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(userId, tokenHash, expiresAt, now)
    .run();

  setCookie(c, 'berms_session', rawToken, { httpOnly: true, sameSite: 'Lax', secure: true, maxAge: 86400, path: '/' });

  return c.json(
    {
      token: rawToken,
      user: {
        id: userId,
        role: 'resident',
        fullName,
        email,
        phone,
        status: 'active',
        agencyId: null,
        agencyCode: null,
        agencyShortName: null,
        isResponderApproved: false,
        availabilityStatus: null,
      },
    },
    201
  );
});

app.post('/api/auth/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  if (!body.email || !body.password) return c.json({ error: 'Valid email and password are required.' }, 400);

  const db = c.env.DB;
  const row = await db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.status, r.name AS role,
              resp.agency_id, resp.is_approved, resp.availability_status,
              ea.code AS agency_code, ea.short_name AS agency_short_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN responders resp ON resp.user_id = u.id
       LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
       WHERE u.email = ?`
    )
    .bind(body.email.trim().toLowerCase())
    .first<Record<string, unknown>>();

  if (!row || !(await verifySecret(body.password, String(row.password_hash)))) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }
  if (row.status === 'pending') return c.json({ error: 'Your responder account is pending administrator approval.' }, 403);
  if (row.status === 'suspended') return c.json({ error: 'Your account has been suspended.' }, 403);
  if (row.role === 'responder' && !row.is_approved) {
    return c.json({ error: 'Responder credentials awaiting administrator approval.' }, 403);
  }

  const now = nowManilaISO();
  const rawToken = generateToken();
  const tokenHash = await hashToken(rawToken);
  const expiresAt = nowManilaISO(new Date(Date.now() + 24 * 3600 * 1000));
  await db
    .prepare('INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(Number(row.id), tokenHash, expiresAt, now)
    .run();

  await logAudit(db, { userId: Number(row.id), action: 'USER_LOGIN', entityType: 'session', entityId: Number(row.id) });

  setCookie(c, 'berms_session', rawToken, { httpOnly: true, sameSite: 'Lax', secure: true, maxAge: 86400, path: '/' });

  return c.json({
    token: rawToken,
    user: {
      id: Number(row.id),
      role: String(row.role),
      fullName: String(row.full_name),
      email: String(row.email),
      phone: row.phone ? String(row.phone) : null,
      status: String(row.status),
      agencyId: row.agency_id ? Number(row.agency_id) : null,
      agencyCode: row.agency_code ? String(row.agency_code) : null,
      agencyShortName: row.agency_short_name ? String(row.agency_short_name) : null,
      isResponderApproved: Boolean(row.is_approved),
      availabilityStatus: row.availability_status ? String(row.availability_status) : null,
    },
  });
});

app.post('/api/auth/logout', async (c) => {
  const token = c.get('sessionToken');
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(token)).run();
  }
  deleteCookie(c, 'berms_session', { path: '/' });
  return c.json({ message: 'Signed out.' });
});

app.get('/api/auth/me', (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  return c.json({ user });
});

app.patch('/api/auth/responder-availability', async (c) => {
  const user = requireUser(c, ['responder']);
  if (user instanceof Response) return user;
  const body = await c.req.json<{ availabilityStatus: string }>();
  await c.env.DB.prepare('UPDATE responders SET availability_status = ?, updated_at = ? WHERE user_id = ?')
    .bind(body.availabilityStatus, nowManilaISO(), user.id)
    .run();
  return c.json({ availabilityStatus: body.availabilityStatus });
});

// ==================== INCIDENTS ROUTES ====================

app.get('/api/incidents/dashboard', async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const db = c.env.DB;

  let where = '1=1';
  const binds: unknown[] = [];
  if (user.role === 'resident') {
    where = 'ei.reporter_user_id = ?';
    binds.push(user.id);
  } else if (user.role === 'responder') {
    where = `EXISTS (SELECT 1 FROM incident_assignments ia WHERE ia.incident_id = ei.id AND ia.agency_id = ? AND ia.acceptance_status != 'reassigned')`;
    binds.push(user.agencyId!);
  }

  const incRes = await db
    .prepare(
      `SELECT ei.id, ei.reference_number, ei.category_id, ec.name AS category_name, ec.color AS category_color,
              ec.icon AS category_icon, ei.barangay_id, b.name AS barangay_name, b.latitude AS barangay_lat,
              b.longitude AS barangay_lng, ei.location_details, ei.latitude, ei.longitude, ei.affected_count,
              ei.priority, ei.current_status, ei.is_public_advisory, ei.reported_at, ei.dispatched_at,
              ei.arrived_at, ei.resolved_at, ei.closed_at
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ${where}
       ORDER BY ei.reported_at DESC`
    )
    .bind(...binds)
    .all<Record<string, unknown>>();

  const incidents = incRes.results || [];
  const assignmentsByIncident = new Map<number, Array<Record<string, unknown>>>();

  if (incidents.length > 0) {
    const ids = incidents.map((i) => Number(i.id));
    const placeholders = ids.map(() => '?').join(',');
    const aRes = await db
      .prepare(
        `SELECT ia.id, ia.incident_id, ia.agency_id, ea.code AS agency_code, ea.short_name AS agency_short_name,
                ia.assignment_type, ia.acceptance_status, ia.assigned_at, ia.responded_at, ia.escalation_notified_at
         FROM incident_assignments ia
         JOIN emergency_agencies ea ON ea.id = ia.agency_id
         WHERE ia.incident_id IN (${placeholders}) ORDER BY ia.assigned_at ASC`
      )
      .bind(...ids)
      .all<Record<string, unknown>>();
    for (const row of aRes.results || []) {
      const id = Number(row.incident_id);
      const list = assignmentsByIncident.get(id) || [];
      list.push(row);
      assignmentsByIncident.set(id, list);
    }
  }

  const enriched: Array<Record<string, unknown>> = incidents.map((inc) => ({
    ...inc,
    mapLatitude: inc.latitude ?? inc.barangay_lat,
    mapLongitude: inc.longitude ?? inc.barangay_lng,
    hasExactGps: inc.latitude !== null && inc.longitude !== null,
    assignments: assignmentsByIncident.get(Number(inc.id)) || [],
  }));

  const resolvedSet = new Set(['Resolved', 'Closed']);
  const totalReports = enriched.length;
  const activeEmergencies = enriched.filter((i) => !resolvedSet.has(String(i.current_status))).length;
  const pendingReports = enriched.filter((i) =>
    ['Report Submitted', 'Under Verification', 'Assigned to Department'].includes(String(i.current_status))
  ).length;
  const dispatchedCount = enriched.filter((i) =>
    ['Responder Dispatched', 'Responder On Site', 'Assistance in Progress'].includes(String(i.current_status))
  ).length;
  const resolvedCount = enriched.filter((i) => resolvedSet.has(String(i.current_status))).length;

  const dispatchMins: number[] = [];
  const resolveMins: number[] = [];
  const byCategoryMap = new Map<string, { name: string; color: string; count: number }>();
  const byBarangayMap = new Map<string, { name: string; count: number }>();
  const byPriorityMap = new Map<string, number>();

  for (const inc of enriched) {
    const repMs = new Date(String(inc.reported_at)).getTime();
    if (inc.dispatched_at) {
      const m = (new Date(String(inc.dispatched_at)).getTime() - repMs) / 60000;
      if (m >= 0) dispatchMins.push(m);
    }
    if (inc.resolved_at) {
      const m = (new Date(String(inc.resolved_at)).getTime() - repMs) / 60000;
      if (m >= 0) resolveMins.push(m);
    }
    const cn = String(inc.category_name);
    const ce = byCategoryMap.get(cn) || { name: cn, color: String(inc.category_color), count: 0 };
    ce.count++;
    byCategoryMap.set(cn, ce);
    const bn = String(inc.barangay_name);
    const be = byBarangayMap.get(bn) || { name: bn, count: 0 };
    be.count++;
    byBarangayMap.set(bn, be);
    const pr = String(inc.priority);
    byPriorityMap.set(pr, (byPriorityMap.get(pr) || 0) + 1);
  }

  let responderWorkload: unknown[] = [];
  if (user.role === 'admin' || user.role === 'responder') {
    const wRes = await db
      .prepare(
        `SELECT ea.id AS agency_id, ea.code, ea.short_name,
                COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' THEN resp.id END) AS total_responders,
                COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' AND resp.availability_status IN ('available','on_duty') THEN resp.id END) AS available_responders,
                COUNT(DISTINCT CASE WHEN resp.is_approved = 1 AND u.status = 'active' AND resp.availability_status = 'dispatched' THEN resp.id END) AS dispatched_responders,
                COUNT(DISTINCT CASE WHEN ia.acceptance_status = 'pending' THEN ia.id END) AS pending_assignments
         FROM emergency_agencies ea
         LEFT JOIN responders resp ON resp.agency_id = ea.id
         LEFT JOIN users u ON u.id = resp.user_id
         LEFT JOIN incident_assignments ia ON ia.agency_id = ea.id AND ia.acceptance_status = 'pending'
         WHERE ea.is_active = 1
         GROUP BY ea.id ORDER BY ea.sort_order ASC`
      )
      .all();
    responderWorkload = wRes.results || [];
  }

  return c.json({
    kpis: {
      totalReports,
      activeEmergencies,
      pendingReports,
      dispatchedCount,
      resolvedCount,
      avgDispatchMinutes: dispatchMins.length ? Math.round((dispatchMins.reduce((a, b) => a + b, 0) / dispatchMins.length) * 10) / 10 : null,
      avgResolutionMinutes: resolveMins.length ? Math.round((resolveMins.reduce((a, b) => a + b, 0) / resolveMins.length) * 10) / 10 : null,
    },
    byCategory: Array.from(byCategoryMap.values()).sort((a, b) => b.count - a.count),
    byBarangay: Array.from(byBarangayMap.values()).sort((a, b) => b.count - a.count),
    byPriority: Array.from(byPriorityMap.entries()).map(([priority, count]) => ({ priority, count })),
    responderWorkload,
    incidents: enriched,
  });
});

app.get('/api/incidents/:id', async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const db = c.env.DB;

  const inc = await db
    .prepare(
      `SELECT ei.*, ec.name AS category_name, ec.color AS category_color,
              b.name AS barangay_name, b.latitude AS barangay_lat, b.longitude AS barangay_lng
       FROM emergency_incidents ei
       JOIN emergency_categories ec ON ec.id = ei.category_id
       JOIN barangays b ON b.id = ei.barangay_id
       WHERE ei.id = ?`
    )
    .bind(incidentId)
    .first<Record<string, unknown>>();
  if (!inc) return c.json({ error: 'Incident not found.' }, 404);

  if (user.role === 'resident' && Number(inc.reporter_user_id) !== user.id) {
    return c.json({ error: 'Not authorized.' }, 403);
  }
  if (user.role === 'responder') {
    const check = await db
      .prepare(`SELECT id FROM incident_assignments WHERE incident_id = ? AND agency_id = ? AND acceptance_status IN ('pending','accepted')`)
      .bind(incidentId, user.agencyId!)
      .first();
    if (!check) return c.json({ error: 'Incident not assigned to your agency.' }, 403);
  }

  const [assigns, hist, atts, comms] = await Promise.all([
    db
      .prepare(
        `SELECT ia.*, ea.code AS agency_code, ea.name AS agency_name, ea.short_name AS agency_short_name, u.full_name AS responder_name
         FROM incident_assignments ia
         JOIN emergency_agencies ea ON ea.id = ia.agency_id
         LEFT JOIN users u ON u.id = ia.responder_user_id
         WHERE ia.incident_id = ? ORDER BY ia.assigned_at ASC`
      )
      .bind(incidentId)
      .all(),
    db
      .prepare(
        `SELECT h.*, u.full_name AS changed_by_name, ea.short_name AS department_name
         FROM incident_status_history h
         LEFT JOIN users u ON u.id = h.changed_by_user_id
         LEFT JOIN emergency_agencies ea ON ea.id = h.department_agency_id
         WHERE h.incident_id = ? ORDER BY h.created_at ASC`
      )
      .bind(incidentId)
      .all(),
    db
      .prepare('SELECT id, original_name, stored_name, mime_type, size_bytes, uploaded_at FROM incident_attachments WHERE incident_id = ?')
      .bind(incidentId)
      .all(),
    user.role === 'resident'
      ? Promise.resolve({ results: [] })
      : db
          .prepare(
            `SELECT ic.*, u.full_name AS sender_name, r.name AS sender_role, ea.short_name AS agency_short_name
             FROM incident_communications ic
             JOIN users u ON u.id = ic.sender_user_id
             JOIN roles r ON r.id = u.role_id
             LEFT JOIN emergency_agencies ea ON ea.id = ic.sender_agency_id
             WHERE ic.incident_id = ? ORDER BY ic.created_at ASC`
          )
          .bind(incidentId)
          .all(),
  ]);

  const { tracking_pin_hash: _omit, ...safeInc } = inc;
  return c.json({
    incident: {
      ...safeInc,
      mapLatitude: inc.latitude ?? inc.barangay_lat,
      mapLongitude: inc.longitude ?? inc.barangay_lng,
      hasExactGps: inc.latitude !== null && inc.longitude !== null,
    },
    assignments: assigns.results || [],
    history: hist.results || [],
    attachments: atts.results || [],
    communications: comms.results || [],
  });
});

app.post('/api/incidents/:id/accept', async (c) => {
  const user = requireUser(c, ['responder', 'admin']);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const body = await c.req.json<{ agencyId?: number; remarks?: string }>().catch(() => ({} as { agencyId?: number; remarks?: string }));
  const targetAgencyId = user.role === 'responder' ? user.agencyId! : body.agencyId;
  if (!targetAgencyId) return c.json({ error: 'Agency ID required.' }, 400);

  const db = c.env.DB;
  const assign = await db
    .prepare(
      `SELECT ia.id, ea.short_name FROM incident_assignments ia
       JOIN emergency_agencies ea ON ea.id = ia.agency_id
       WHERE ia.incident_id = ? AND ia.agency_id = ? AND ia.acceptance_status = 'pending'
       ORDER BY ia.id DESC LIMIT 1`
    )
    .bind(incidentId, targetAgencyId)
    .first<{ id: number; short_name: string }>();
  if (!assign) return c.json({ error: 'No pending assignment found.' }, 404);

  const inc = await db.prepare('SELECT reference_number, current_status, reporter_user_id FROM emergency_incidents WHERE id = ?').bind(incidentId).first<Record<string, unknown>>();
  if (!inc) return c.json({ error: 'Incident not found.' }, 404);

  const now = nowManilaISO();
  await db
    .prepare(`UPDATE incident_assignments SET acceptance_status = 'accepted', responder_user_id = ?, responded_at = ? WHERE id = ?`)
    .bind(user.id, now, assign.id)
    .run();

  const early = new Set(['Report Submitted', 'Under Verification', 'Assigned to Department']);
  const nextStatus = early.has(String(inc.current_status)) ? 'Responder Accepted' : String(inc.current_status);
  await db.prepare('UPDATE emergency_incidents SET current_status = ?, updated_at = ? WHERE id = ?').bind(nextStatus, now, incidentId).run();
  await db
    .prepare(`INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at) VALUES (?, 'Responder Accepted', ?, ?, ?, ?, ?)`)
    .bind(incidentId, user.id, targetAgencyId, body.remarks || `${assign.short_name} accepted the incident.`, 'Assignment confirmed.', now)
    .run();

  if (user.role === 'responder') {
    await db.prepare(`UPDATE responders SET availability_status = 'on_duty', updated_at = ? WHERE user_id = ?`).bind(now, user.id).run();
  }
  await createNotification(db, {
    roleTarget: 'admin',
    incidentId,
    type: 'assignment_accepted',
    title: `Accepted: ${String(inc.reference_number)}`,
    message: `${user.fullName} (${assign.short_name}) accepted the assignment.`,
  });
  return c.json({ message: 'Assignment accepted.' });
});

app.post('/api/incidents/:id/decline', async (c) => {
  const user = requireUser(c, ['responder', 'admin']);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const body = await c.req.json<{ reason: string; agencyId?: number }>();
  if (!body.reason || body.reason.trim().length < 5) return c.json({ error: 'Decline reason (min 5 chars) required.' }, 400);

  const targetAgencyId = user.role === 'responder' ? user.agencyId! : body.agencyId;
  if (!targetAgencyId) return c.json({ error: 'Agency ID required.' }, 400);
  const db = c.env.DB;
  const assign = await db
    .prepare(`SELECT ia.id, ea.short_name FROM incident_assignments ia JOIN emergency_agencies ea ON ea.id = ia.agency_id WHERE ia.incident_id = ? AND ia.agency_id = ? AND ia.acceptance_status IN ('pending','accepted') ORDER BY ia.id DESC LIMIT 1`)
    .bind(incidentId, targetAgencyId)
    .first<{ id: number; short_name: string }>();
  if (!assign) return c.json({ error: 'No active assignment found.' }, 404);

  const inc = await db.prepare('SELECT reference_number, current_status FROM emergency_incidents WHERE id = ?').bind(incidentId).first<Record<string, unknown>>();
  if (!inc) return c.json({ error: 'Incident not found.' }, 404);

  const now = nowManilaISO();
  await db
    .prepare(`UPDATE incident_assignments SET acceptance_status = 'declined', responder_user_id = ?, decline_reason = ?, responded_at = ? WHERE id = ?`)
    .bind(user.id, body.reason.trim(), now, assign.id)
    .run();
  await db
    .prepare(`INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(incidentId, String(inc.current_status), user.id, targetAgencyId, `${assign.short_name} declined. Reason: ${body.reason}`, 'Requires reassignment.', now)
    .run();
  await createNotification(db, {
    roleTarget: 'admin',
    incidentId,
    type: 'assignment_declined',
    title: `DECLINED: ${String(inc.reference_number)}`,
    message: `${assign.short_name} declined: ${body.reason}`,
  });
  return c.json({ message: 'Assignment declined.' });
});

app.post('/api/incidents/:id/status', async (c) => {
  const user = requireUser(c, ['responder', 'admin']);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const body = await c.req.json<{ status: string; remarks?: string; actionsTaken?: string }>();
  if (!WORKFLOW_STATUSES.includes(body.status as any)) return c.json({ error: 'Invalid status.' }, 400);

  const db = c.env.DB;
  const inc = await db.prepare('SELECT * FROM emergency_incidents WHERE id = ?').bind(incidentId).first<Record<string, unknown>>();
  if (!inc) return c.json({ error: 'Incident not found.' }, 404);

  if ((body.status === 'Resolved' || body.status === 'Closed') && !body.remarks?.trim() && !body.actionsTaken?.trim()) {
    return c.json({ error: 'Remarks or actions taken required to resolve/close.' }, 400);
  }

  const now = nowManilaISO();
  const sets = ['current_status = ?', 'updated_at = ?'];
  const vals: unknown[] = [body.status, now];
  if (body.status === 'Under Verification' && !inc.verified_at) { sets.push('verified_at = ?'); vals.push(now); }
  if (body.status === 'Responder Dispatched' && !inc.dispatched_at) { sets.push('dispatched_at = ?'); vals.push(now); }
  if (body.status === 'Responder On Site' && !inc.arrived_at) { sets.push('arrived_at = ?'); vals.push(now); }
  if (body.status === 'Resolved' && !inc.resolved_at) { sets.push('resolved_at = ?'); vals.push(now); }
  if (body.status === 'Closed' && !inc.closed_at) {
    sets.push('closed_at = ?'); vals.push(now);
    if (!inc.resolved_at) { sets.push('resolved_at = ?'); vals.push(now); }
  }
  vals.push(incidentId);
  await db.prepare(`UPDATE emergency_incidents SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

  if (user.agencyId) {
    if (body.status === 'Responder Dispatched') {
      await db.prepare(`UPDATE incident_assignments SET dispatched_at = COALESCE(dispatched_at, ?) WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`).bind(now, incidentId, user.agencyId).run();
    } else if (body.status === 'Responder On Site') {
      await db.prepare(`UPDATE incident_assignments SET arrived_at = COALESCE(arrived_at, ?) WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`).bind(now, incidentId, user.agencyId).run();
    } else if (body.status === 'Resolved' || body.status === 'Closed') {
      await db.prepare(`UPDATE incident_assignments SET resolved_at = COALESCE(resolved_at, ?) WHERE incident_id = ? AND agency_id = ? AND acceptance_status = 'accepted'`).bind(now, incidentId, user.agencyId).run();
    }
  }

  await db
    .prepare(`INSERT INTO incident_status_history (incident_id, status, changed_by_user_id, department_agency_id, remarks, actions_taken, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(incidentId, body.status, user.id, user.agencyId ?? null, body.remarks || null, body.actionsTaken || null, now)
    .run();

  await createNotification(db, {
    roleTarget: 'admin',
    incidentId,
    type: 'status_changed',
    title: `Status: ${String(inc.reference_number)} → ${body.status}`,
    message: `${user.fullName} updated status to ${body.status}.`,
  });
  return c.json({ message: `Status updated to ${body.status}.` });
});

app.post('/api/incidents/:id/assign', async (c) => {
  const user = requireUser(c, ['responder', 'admin']);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const body = await c.req.json<{ agencyId: number; assignmentType?: string; replaceExisting?: boolean; notes?: string }>();
  const assignmentType = user.role === 'responder' ? 'backup_request' : body.assignmentType || 'manual';

  const db = c.env.DB;
  const inc = await db.prepare('SELECT reference_number, current_status FROM emergency_incidents WHERE id = ?').bind(incidentId).first<Record<string, unknown>>();
  const ag = await db.prepare('SELECT id, short_name FROM emergency_agencies WHERE id = ?').bind(body.agencyId).first<{ id: number; short_name: string }>();
  if (!inc || !ag) return c.json({ error: 'Incident or agency not found.' }, 404);

  const now = nowManilaISO();
  if (body.replaceExisting && user.role === 'admin') {
    await db.prepare(`UPDATE incident_assignments SET acceptance_status = 'reassigned' WHERE incident_id = ? AND acceptance_status IN ('pending','declined')`).bind(incidentId).run();
  }
  await db
    .prepare(`INSERT INTO incident_assignments (incident_id, agency_id, assigned_by_user_id, assignment_type, acceptance_status, notes, assigned_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)`)
    .bind(incidentId, ag.id, user.id, assignmentType, body.notes || null, now)
    .run();
  await createNotification(db, {
    agencyId: ag.id,
    incidentId,
    type: assignmentType === 'backup_request' ? 'backup_requested' : 'incident_assigned',
    title: `${assignmentType === 'backup_request' ? 'Backup' : 'Assigned'}: ${String(inc.reference_number)}`,
    message: `${user.fullName} assigned ${ag.short_name}. Awaiting confirmation.`,
  });
  return c.json({ message: `${ag.short_name} assigned.` }, 201);
});

app.post('/api/incidents/:id/communications', async (c) => {
  const user = requireUser(c, ['responder', 'admin']);
  if (user instanceof Response) return user;
  const incidentId = Number(c.req.param('id'));
  const body = await c.req.json<{ message: string }>();
  if (!body.message?.trim()) return c.json({ error: 'Message required.' }, 400);
  const now = nowManilaISO();
  const ins = await c.env.DB.prepare(
    `INSERT INTO incident_communications (incident_id, sender_user_id, sender_agency_id, message, is_internal, created_at) VALUES (?, ?, ?, ?, 1, ?)`
  )
    .bind(incidentId, user.id, user.agencyId ?? null, body.message.trim(), now)
    .run();
  return c.json({ id: Number(ins.meta.last_row_id), createdAt: now }, 201);
});

app.patch('/api/incidents/:id/public-advisory', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const body = await c.req.json<{ isPublicAdvisory: boolean }>();
  await c.env.DB.prepare('UPDATE emergency_incidents SET is_public_advisory = ?, updated_at = ? WHERE id = ?')
    .bind(body.isPublicAdvisory ? 1 : 0, nowManilaISO(), Number(c.req.param('id')))
    .run();
  return c.json({ isPublicAdvisory: body.isPublicAdvisory });
});

// ==================== ADMIN ROUTES ====================

app.get('/api/admin/users', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare(
    `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.created_at, r.name AS role,
            resp.id AS responder_id, resp.agency_id, resp.badge_number, resp.position_title,
            resp.availability_status, resp.is_approved, ea.short_name AS agency_short_name
     FROM users u JOIN roles r ON r.id = u.role_id
     LEFT JOIN responders resp ON resp.user_id = u.id
     LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
     ORDER BY u.created_at DESC`
  ).all();
  return c.json({ users: res.results || [] });
});

app.post('/api/admin/responders', async (c) => {
  const admin = requireUser(c, ['admin']);
  if (admin instanceof Response) return admin;
  const b = await c.req.json<Record<string, any>>();
  const email = String(b.email || '').trim().toLowerCase();
  const db = c.env.DB;
  if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) {
    return c.json({ error: 'Email already registered.' }, 409);
  }
  const roleRow = await db.prepare(`SELECT id FROM roles WHERE name = 'responder'`).first<{ id: number }>();
  const now = nowManilaISO();
  const pwHash = await hashSecret(String(b.password));
  const uRes = await db
    .prepare(`INSERT INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`)
    .bind(roleRow!.id, b.fullName, email, b.phone, pwHash, now, now, now)
    .run();
  const userId = Number(uRes.meta.last_row_id);
  await db
    .prepare(`INSERT INTO responders (user_id, agency_id, badge_number, position_title, availability_status, is_approved, approved_by, approved_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'available', 1, ?, ?, ?, ?)`)
    .bind(userId, Number(b.agencyId), b.badgeNumber ?? null, b.positionTitle ?? null, admin.id, now, now, now)
    .run();
  return c.json({ id: userId, message: 'Authorized responder created.' }, 201);
});

app.patch('/api/admin/responders/:userId/approve', async (c) => {
  const admin = requireUser(c, ['admin']);
  if (admin instanceof Response) return admin;
  const userId = Number(c.req.param('userId'));
  const body = await c.req.json<{ approve: boolean }>();
  const now = nowManilaISO();
  if (body.approve) {
    await c.env.DB.prepare(`UPDATE users SET status = 'active', updated_at = ? WHERE id = ?`).bind(now, userId).run();
    await c.env.DB.prepare(`UPDATE responders SET is_approved = 1, approved_by = ?, approved_at = ?, updated_at = ? WHERE user_id = ?`).bind(admin.id, now, now, userId).run();
  } else {
    await c.env.DB.prepare(`UPDATE users SET status = 'suspended', updated_at = ? WHERE id = ?`).bind(now, userId).run();
    await c.env.DB.prepare(`UPDATE responders SET is_approved = 0, updated_at = ? WHERE user_id = ?`).bind(now, userId).run();
  }
  return c.json({ message: body.approve ? 'Responder approved.' : 'Responder suspended.' });
});

app.get('/api/admin/agencies', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare(
    `SELECT ea.*, ac.id AS contact_id, ac.label AS contact_label, ac.phone_number, ac.alt_phone_number, ac.contact_person, ac.is_placeholder
     FROM emergency_agencies ea LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1 ORDER BY ea.sort_order ASC`
  ).all();
  return c.json({ agencies: res.results || [] });
});

app.put('/api/admin/agencies/:id', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const id = Number(c.req.param('id'));
  const d = await c.req.json<Record<string, any>>();
  const now = nowManilaISO();
  await c.env.DB.prepare(
    `UPDATE emergency_agencies SET name = ?, short_name = ?, description = ?, office_address = ?, coverage_area = ?, services = ?, operating_hours = ?, is_active = ?, updated_at = ? WHERE id = ?`
  )
    .bind(d.name, d.shortName, d.description || '', d.officeAddress, d.coverageArea, d.services, d.operatingHours, d.isActive ? 1 : 0, now, id)
    .run();
  await c.env.DB.prepare(
    `UPDATE agency_contacts SET label = ?, phone_number = ?, alt_phone_number = ?, contact_person = ?, is_placeholder = ?, updated_at = ? WHERE agency_id = ? AND is_primary = 1`
  )
    .bind(d.contactLabel || 'Official Hotline', d.phoneNumber, d.altPhoneNumber ?? null, d.contactPerson ?? null, d.isPlaceholder ? 1 : 0, now, id)
    .run();
  return c.json({ message: 'Agency updated.' });
});

app.get('/api/admin/barangays', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM barangays ORDER BY name ASC').all();
  return c.json({ barangays: res.results || [] });
});

app.get('/api/admin/routing', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const [cats, rules] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM emergency_categories ORDER BY sort_order ASC').all(),
    c.env.DB.prepare(
      `SELECT r.*, ea.code AS agency_code, ea.short_name AS agency_short_name FROM category_routing_rules r JOIN emergency_agencies ea ON ea.id = r.agency_id`
    ).all(),
  ]);
  return c.json({ categories: cats.results || [], rules: rules.results || [] });
});

app.put('/api/admin/routing/:categoryId', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const categoryId = Number(c.req.param('categoryId'));
  const body = await c.req.json<{ rules: Array<{ agencyId: number; isPrimary: boolean; autoNotify: boolean; notes?: string | null }> }>();
  await c.env.DB.prepare('DELETE FROM category_routing_rules WHERE category_id = ?').bind(categoryId).run();
  for (const r of body.rules) {
    await c.env.DB.prepare('INSERT INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes) VALUES (?, ?, ?, ?, ?)')
      .bind(categoryId, r.agencyId, r.isPrimary ? 1 : 0, r.autoNotify ? 1 : 0, r.notes ?? null)
      .run();
  }
  return c.json({ message: 'Routing rules updated.' });
});

app.get('/api/admin/settings', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM system_settings ORDER BY key ASC').all();
  return c.json({ settings: res.results || [] });
});

app.put('/api/admin/settings', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const body = await c.req.json<{ updates: Record<string, string> }>();
  const now = nowManilaISO();
  for (const [k, v] of Object.entries(body.updates)) {
    await c.env.DB.prepare('UPDATE system_settings SET value = ?, updated_by_user_id = ?, updated_at = ? WHERE key = ?')
      .bind(v, user.id, now, k)
      .run();
  }
  return c.json({ message: 'Settings saved.' });
});

app.get('/api/admin/announcements', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare('SELECT * FROM safety_announcements ORDER BY created_at DESC').all();
  return c.json({ announcements: res.results || [] });
});

app.post('/api/admin/announcements', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const b = await c.req.json<{ title: string; content: string; severity: string; isPublished: boolean }>();
  const now = nowManilaISO();
  const ins = await c.env.DB.prepare(
    'INSERT INTO safety_announcements (title, content, severity, is_published, created_by_user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(b.title, b.content, b.severity, b.isPublished ? 1 : 0, user.id, now, now)
    .run();
  return c.json({ id: Number(ins.meta.last_row_id) }, 201);
});

app.delete('/api/admin/announcements/:id', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  await c.env.DB.prepare('DELETE FROM safety_announcements WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.json({ message: 'Deleted.' });
});

app.get('/api/admin/calls', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare(
    `SELECT c.*, ea.short_name AS agency_short_name, ea.code AS agency_code FROM call_activity_records c JOIN emergency_agencies ea ON ea.id = c.agency_id ORDER BY c.called_at DESC LIMIT 200`
  ).all();
  return c.json({ calls: res.results || [] });
});

app.get('/api/admin/audit-logs', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare(
    `SELECT al.*, u.full_name AS user_name, u.email AS user_email FROM audit_logs al LEFT JOIN users u ON u.id = al.user_id ORDER BY al.created_at DESC LIMIT 250`
  ).all();
  return c.json({ logs: res.results || [] });
});

// ==================== REPORTS ROUTES ====================

app.get('/api/reports/compile', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const defaults = getManilaDateParts();
  const year = Number(c.req.query('year') || defaults.year);
  const month = c.req.query('month') !== undefined ? Number(c.req.query('month')) : defaults.month;
  const report = await compileD1ReportData(c.env.DB, year, month);
  return c.json({ report });
});

app.post('/api/reports/snapshot', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const b = await c.req.json<{ year: number; month: number; notes?: string | null }>();
  const report = await compileD1ReportData(c.env.DB, b.year, b.month);
  const now = nowManilaISO();
  const ins = await c.env.DB.prepare(
    'INSERT INTO monthly_reports (report_month, report_year, generated_by_user_id, summary_json, notes, generated_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(b.month, b.year, user.id, JSON.stringify(report), b.notes ?? null, now)
    .run();
  return c.json({ id: Number(ins.meta.last_row_id), generatedAt: now, report }, 201);
});

app.get('/api/reports/snapshots', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const res = await c.env.DB.prepare(
    `SELECT mr.id, mr.report_month, mr.report_year, mr.notes, mr.generated_at, u.full_name AS generated_by_name
     FROM monthly_reports mr LEFT JOIN users u ON u.id = mr.generated_by_user_id ORDER BY mr.generated_at DESC LIMIT 60`
  ).all();
  return c.json({ snapshots: res.results || [] });
});

app.get('/api/reports/snapshots/:id', async (c) => {
  const user = requireUser(c, ['admin']);
  if (user instanceof Response) return user;
  const row = await c.env.DB.prepare(
    `SELECT mr.*, u.full_name AS generated_by_name FROM monthly_reports mr LEFT JOIN users u ON u.id = mr.generated_by_user_id WHERE mr.id = ?`
  )
    .bind(Number(c.req.param('id')))
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Snapshot not found.' }, 404);
  return c.json({
    snapshot: {
      id: Number(row.id),
      reportMonth: Number(row.report_month),
      reportYear: Number(row.report_year),
      notes: row.notes ? String(row.notes) : null,
      generatedByName: row.generated_by_name ? String(row.generated_by_name) : null,
      generatedAt: String(row.generated_at),
      report: JSON.parse(String(row.summary_json)),
    },
  });
});

// ==================== NOTIFICATIONS ROUTES ====================

app.get('/api/notifications', async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const db = c.env.DB;
  let res;
  if (user.role === 'admin') {
    res = await db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? OR role_target IN ('admin','all') ORDER BY created_at DESC LIMIT 60`)
      .bind(user.id)
      .all();
  } else if (user.role === 'responder') {
    res = await db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? OR agency_id = ? OR role_target IN ('responder','all') ORDER BY created_at DESC LIMIT 60`)
      .bind(user.id, user.agencyId ?? -1)
      .all();
  } else {
    res = await db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? OR role_target IN ('resident','all') ORDER BY created_at DESC LIMIT 40`)
      .bind(user.id)
      .all();
  }
  return c.json({ notifications: res.results || [] });
});

app.post('/api/notifications/mark-read', async (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const b = await c.req.json<{ id?: number }>().catch(() => ({} as { id?: number }));
  const db = c.env.DB;
  if (b.id) {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').bind(b.id).run();
  } else if (user.role === 'admin') {
    await db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? OR role_target IN ('admin','all')`).bind(user.id).run();
  } else if (user.role === 'responder') {
    await db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? OR agency_id = ? OR role_target IN ('responder','all')`).bind(user.id, user.agencyId ?? -1).run();
  } else {
    await db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? OR role_target IN ('resident','all')`).bind(user.id).run();
  }
  return c.json({ ok: true });
});

app.get('/api/notifications/stream', (c) => {
  const user = requireUser(c);
  if (user instanceof Response) return user;
  const body = `retry: 30000\nevent: connected\ndata: ${JSON.stringify({ role: user.role })}\n\n`;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  });
});

// Fallback to Cloudflare Workers Static Assets (SPA)
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;

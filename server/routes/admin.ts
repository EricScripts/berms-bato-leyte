import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { nowManilaISO } from '../config.js';
import { logAudit, requireAuth, requireRole } from '../middleware/auth.js';
import { hashSecret } from '../utils/crypto.js';
import { createNotification } from '../services/notifications.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

// 1. Users & Responders Management
adminRouter.get('/users', (_req, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT
        u.id, u.full_name, u.email, u.phone, u.status, u.created_at,
        r.name AS role, r.display_name AS role_display_name,
        resp.id AS responder_id, resp.agency_id, resp.badge_number, resp.position_title,
        resp.availability_status, resp.is_approved, resp.approved_at,
        ea.short_name AS agency_short_name, ea.code AS agency_code
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN responders resp ON resp.user_id = u.id
       LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
       ORDER BY u.created_at DESC`
    )
    .all();
  res.json({ users });
});

adminRouter.post('/responders', (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(150),
    email: z.string().trim().email().max(190),
    phone: z.string().trim().min(7).max(40),
    password: z.string().min(8).max(128),
    agencyId: z.number().int().positive(),
    badgeNumber: z.string().trim().max(60).optional().nullable(),
    positionTitle: z.string().trim().max(120).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid responder data.' });
    return;
  }

  const db = getDb();
  const data = parsed.data;
  const emailLower = data.email.toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(emailLower)) {
    res.status(409).json({ error: 'Email already registered.' });
    return;
  }

  const roleRow = db.prepare(`SELECT id FROM roles WHERE name = 'responder'`).get() as { id: number };
  const now = nowManilaISO();
  const passwordHash = hashSecret(data.password);

  const userId = withTransaction(db, () => {
    const uRes = db
      .prepare(
        `INSERT INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      )
      .run(roleRow.id, data.fullName, emailLower, data.phone, passwordHash, now, now, now);
    const id = Number(uRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO responders (user_id, agency_id, badge_number, position_title, availability_status, is_approved, approved_by, approved_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'available', 1, ?, ?, ?, ?)`
    ).run(id, data.agencyId, data.badgeNumber ?? null, data.positionTitle ?? null, req.user!.id, now, now, now);

    logAudit(db, {
      userId: req.user!.id,
      action: 'RESPONDER_CREATED_BY_ADMIN',
      entityType: 'user',
      entityId: id,
      details: { agencyId: data.agencyId, email: emailLower },
      ipAddress: req.ip,
    });
    return id;
  });

  res.status(201).json({ id: userId, message: 'Authorized responder account created and approved.' });
});

adminRouter.patch('/responders/:userId/approve', (req, res) => {
  const userId = Number(req.params.userId);
  const schema = z.object({ approve: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval payload.' });
    return;
  }

  const db = getDb();
  const now = nowManilaISO();
  withTransaction(db, () => {
    if (parsed.data.approve) {
      db.prepare(`UPDATE users SET status = 'active', updated_at = ? WHERE id = ?`).run(now, userId);
      db.prepare(
        `UPDATE responders SET is_approved = 1, approved_by = ?, approved_at = ?, updated_at = ? WHERE user_id = ?`
      ).run(req.user!.id, now, now, userId);
    } else {
      db.prepare(`UPDATE users SET status = 'suspended', updated_at = ? WHERE id = ?`).run(now, userId);
      db.prepare(`UPDATE responders SET is_approved = 0, updated_at = ? WHERE user_id = ?`).run(now, userId);
    }
    logAudit(db, {
      userId: req.user!.id,
      action: parsed.data.approve ? 'RESPONDER_APPROVED' : 'RESPONDER_REJECTED',
      entityType: 'user',
      entityId: userId,
      ipAddress: req.ip,
    });
  });

  res.json({ message: parsed.data.approve ? 'Responder approved.' : 'Responder account suspended.' });
});

adminRouter.patch('/users/:id/status', (req, res) => {
  const targetId = Number(req.params.id);
  const schema = z.object({ status: z.enum(['active', 'pending', 'suspended']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  if (targetId === req.user!.id && parsed.data.status !== 'active') {
    res.status(400).json({ error: 'You cannot suspend your own administrator account.' });
    return;
  }
  const db = getDb();
  db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(parsed.data.status, nowManilaISO(), targetId);
  logAudit(db, {
    userId: req.user!.id,
    action: 'USER_STATUS_CHANGED',
    entityType: 'user',
    entityId: targetId,
    details: { status: parsed.data.status },
    ipAddress: req.ip,
  });
  res.json({ status: parsed.data.status });
});

// 2. Agencies & Hotline Contacts CRUD
adminRouter.get('/agencies', (_req, res) => {
  const db = getDb();
  const agencies = db
    .prepare(
      `SELECT ea.*,
        ac.id AS contact_id, ac.label AS contact_label, ac.phone_number, ac.alt_phone_number,
        ac.contact_person, ac.is_placeholder
       FROM emergency_agencies ea
       LEFT JOIN agency_contacts ac ON ac.agency_id = ea.id AND ac.is_primary = 1
       ORDER BY ea.sort_order ASC`
    )
    .all();
  res.json({ agencies });
});

adminRouter.post('/agencies', (req, res) => {
  const schema = z.object({
    code: z.string().trim().min(2).max(20).toUpperCase(),
    name: z.string().trim().min(3).max(180),
    shortName: z.string().trim().min(2).max(60),
    description: z.string().trim().max(500).default(''),
    officeAddress: z.string().trim().min(3).max(255),
    coverageArea: z.string().trim().min(2).max(180),
    services: z.string().trim().min(2).max(500),
    operatingHours: z.string().trim().min(2).max(120),
    phoneNumber: z.string().trim().min(3).max(60),
    altPhoneNumber: z.string().trim().max(60).optional().nullable(),
    contactPerson: z.string().trim().max(150).optional().nullable(),
    isPlaceholder: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agency payload.' });
    return;
  }

  const db = getDb();
  const d = parsed.data;
  const now = nowManilaISO();
  const agencyId = withTransaction(db, () => {
    const resAg = db
      .prepare(
        `INSERT INTO emergency_agencies (code, name, short_name, description, office_address, coverage_area, services, operating_hours, is_active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 99, ?, ?)`
      )
      .run(d.code, d.name, d.shortName, d.description, d.officeAddress, d.coverageArea, d.services, d.operatingHours, now, now);
    const id = Number(resAg.lastInsertRowid);
    db.prepare(
      `INSERT INTO agency_contacts (agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(id, `${d.shortName} Official Hotline`, d.phoneNumber, d.altPhoneNumber ?? null, d.contactPerson ?? null, d.isPlaceholder ? 1 : 0, now);

    logAudit(db, {
      userId: req.user!.id,
      action: 'AGENCY_CREATED',
      entityType: 'agency',
      entityId: id,
      details: { code: d.code, shortName: d.shortName },
      ipAddress: req.ip,
    });
    return id;
  });

  res.status(201).json({ id: agencyId, message: 'Agency created.' });
});

adminRouter.put('/agencies/:id', (req, res) => {
  const agencyId = Number(req.params.id);
  const schema = z.object({
    name: z.string().trim().min(3).max(180),
    shortName: z.string().trim().min(2).max(60),
    description: z.string().trim().max(500).default(''),
    officeAddress: z.string().trim().min(3).max(255),
    coverageArea: z.string().trim().min(2).max(180),
    services: z.string().trim().min(2).max(500),
    operatingHours: z.string().trim().min(2).max(120),
    isActive: z.boolean().default(true),
    contactLabel: z.string().trim().min(2).max(120).default('Official Emergency Hotline'),
    phoneNumber: z.string().trim().min(3).max(60),
    altPhoneNumber: z.string().trim().max(60).optional().nullable(),
    contactPerson: z.string().trim().max(150).optional().nullable(),
    isPlaceholder: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agency update.' });
    return;
  }

  const db = getDb();
  const d = parsed.data;
  const now = nowManilaISO();
  withTransaction(db, () => {
    db.prepare(
      `UPDATE emergency_agencies
       SET name = ?, short_name = ?, description = ?, office_address = ?, coverage_area = ?,
           services = ?, operating_hours = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(d.name, d.shortName, d.description, d.officeAddress, d.coverageArea, d.services, d.operatingHours, d.isActive ? 1 : 0, now, agencyId);

    const existingContact = db
      .prepare('SELECT id FROM agency_contacts WHERE agency_id = ? AND is_primary = 1')
      .get(agencyId) as { id: number } | undefined;

    if (existingContact) {
      db.prepare(
        `UPDATE agency_contacts
         SET label = ?, phone_number = ?, alt_phone_number = ?, contact_person = ?, is_placeholder = ?, updated_at = ?
         WHERE id = ?`
      ).run(d.contactLabel, d.phoneNumber, d.altPhoneNumber ?? null, d.contactPerson ?? null, d.isPlaceholder ? 1 : 0, now, existingContact.id);
    } else {
      db.prepare(
        `INSERT INTO agency_contacts (agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(agencyId, d.contactLabel, d.phoneNumber, d.altPhoneNumber ?? null, d.contactPerson ?? null, d.isPlaceholder ? 1 : 0, now);
    }

    logAudit(db, {
      userId: req.user!.id,
      action: 'AGENCY_UPDATED',
      entityType: 'agency',
      entityId: agencyId,
      details: { phoneNumber: d.phoneNumber, isPlaceholder: d.isPlaceholder },
      ipAddress: req.ip,
    });
  });

  res.json({ message: 'Agency profile and hotline updated.' });
});

// 3. Barangays CRUD
adminRouter.get('/barangays', (_req, res) => {
  const db = getDb();
  res.json({ barangays: db.prepare('SELECT * FROM barangays ORDER BY name ASC').all() });
});

adminRouter.post('/barangays', (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    districtType: z.enum(['Poblacion', 'Coastal', 'Upland', 'Rural']),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    isCoastal: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid barangay data.' });
    return;
  }
  const db = getDb();
  const d = parsed.data;
  const result = db
    .prepare(
      `INSERT INTO barangays (name, district_type, latitude, longitude, is_coastal, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .run(d.name, d.districtType, d.latitude, d.longitude, d.isCoastal ? 1 : 0, nowManilaISO());
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

adminRouter.put('/barangays/:id', (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    name: z.string().trim().min(2).max(120),
    districtType: z.enum(['Poblacion', 'Coastal', 'Upland', 'Rural']),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    isCoastal: z.boolean(),
    isActive: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid barangay update.' });
    return;
  }
  const db = getDb();
  const d = parsed.data;
  db.prepare(
    `UPDATE barangays SET name = ?, district_type = ?, latitude = ?, longitude = ?, is_coastal = ?, is_active = ? WHERE id = ?`
  ).run(d.name, d.districtType, d.latitude, d.longitude, d.isCoastal ? 1 : 0, d.isActive ? 1 : 0, id);
  res.json({ message: 'Barangay updated.' });
});

// 4. Categories & Configurable Routing Rules
adminRouter.get('/routing', (_req, res) => {
  const db = getDb();
  const categories = db.prepare('SELECT * FROM emergency_categories ORDER BY sort_order ASC').all();
  const rules = db
    .prepare(
      `SELECT r.*, ea.code AS agency_code, ea.short_name AS agency_short_name
       FROM category_routing_rules r
       JOIN emergency_agencies ea ON ea.id = r.agency_id`
    )
    .all();
  res.json({ categories, rules });
});

adminRouter.put('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    defaultPriority: z.enum(['low', 'medium', 'high', 'critical']),
    description: z.string().trim().min(3).max(500),
    isActive: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid category payload.' });
    return;
  }
  const db = getDb();
  db.prepare('UPDATE emergency_categories SET default_priority = ?, description = ?, is_active = ? WHERE id = ?').run(
    parsed.data.defaultPriority,
    parsed.data.description,
    parsed.data.isActive ? 1 : 0,
    id
  );
  logAudit(db, {
    userId: req.user!.id,
    action: 'CATEGORY_UPDATED',
    entityType: 'category',
    entityId: id,
    details: parsed.data,
    ipAddress: req.ip,
  });
  res.json({ message: 'Emergency category updated.' });
});

adminRouter.put('/routing/:categoryId', (req, res) => {
  const categoryId = Number(req.params.categoryId);
  const schema = z.object({
    rules: z
      .array(
        z.object({
          agencyId: z.number().int().positive(),
          isPrimary: z.boolean().default(true),
          autoNotify: z.boolean().default(true),
          notes: z.string().trim().max(255).optional().nullable(),
        })
      )
      .min(1, 'At least one agency must be assigned per category.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid routing rules.' });
    return;
  }

  const db = getDb();
  withTransaction(db, () => {
    db.prepare('DELETE FROM category_routing_rules WHERE category_id = ?').run(categoryId);
    const ins = db.prepare(
      `INSERT INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
       VALUES (?, ?, ?, ?, ?)`
    );
    for (const r of parsed.data.rules) {
      ins.run(categoryId, r.agencyId, r.isPrimary ? 1 : 0, r.autoNotify ? 1 : 0, r.notes ?? null);
    }
    logAudit(db, {
      userId: req.user!.id,
      action: 'ROUTING_RULES_UPDATED',
      entityType: 'category_routing',
      entityId: categoryId,
      details: { ruleCount: parsed.data.rules.length },
      ipAddress: req.ip,
    });
  });

  res.json({ message: 'Emergency routing rules updated.' });
});

// 5. Safety Announcements
adminRouter.get('/announcements', (_req, res) => {
  const db = getDb();
  res.json({
    announcements: db.prepare('SELECT * FROM safety_announcements ORDER BY created_at DESC').all(),
  });
});

adminRouter.post('/announcements', (req, res) => {
  const schema = z.object({
    title: z.string().trim().min(3).max(200),
    content: z.string().trim().min(5).max(3000),
    severity: z.enum(['info', 'advisory', 'warning', 'emergency']),
    isPublished: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid announcement.' });
    return;
  }
  const db = getDb();
  const now = nowManilaISO();
  const resIns = db
    .prepare(
      `INSERT INTO safety_announcements (title, content, severity, is_published, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(parsed.data.title, parsed.data.content, parsed.data.severity, parsed.data.isPublished ? 1 : 0, req.user!.id, now, now);

  if (parsed.data.isPublished) {
    createNotification(db, {
      roleTarget: 'all',
      type: 'safety_announcement',
      title: `Advisory: ${parsed.data.title}`,
      message: parsed.data.content.slice(0, 160),
    });
  }
  res.status(201).json({ id: Number(resIns.lastInsertRowid) });
});

adminRouter.delete('/announcements/:id', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM safety_announcements WHERE id = ?').run(Number(req.params.id));
  res.json({ message: 'Announcement deleted.' });
});

// 6. System Settings
adminRouter.get('/settings', (_req, res) => {
  const db = getDb();
  res.json({ settings: db.prepare('SELECT * FROM system_settings ORDER BY key ASC').all() });
});

adminRouter.put('/settings', (req, res) => {
  const schema = z.object({
    updates: z.record(z.string(), z.string()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings update.' });
    return;
  }
  const db = getDb();
  const now = nowManilaISO();
  withTransaction(db, () => {
    const stmt = db.prepare(
      `UPDATE system_settings SET value = ?, updated_by_user_id = ?, updated_at = ? WHERE key = ?`
    );
    for (const [key, value] of Object.entries(parsed.data.updates)) {
      stmt.run(value, req.user!.id, now, key);
    }
    logAudit(db, {
      userId: req.user!.id,
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'system_settings',
      details: parsed.data.updates,
      ipAddress: req.ip,
    });
  });
  res.json({ message: 'System settings saved.' });
});

// 7. Call Activity & Audit Logs
adminRouter.get('/calls', (_req, res) => {
  const db = getDb();
  const calls = db
    .prepare(
      `SELECT c.*, ea.short_name AS agency_short_name, ea.code AS agency_code
       FROM call_activity_records c
       JOIN emergency_agencies ea ON ea.id = c.agency_id
       ORDER BY c.called_at DESC LIMIT 200`
    )
    .all();
  res.json({ calls });
});

adminRouter.get('/audit-logs', (_req, res) => {
  const db = getDb();
  const logs = db
    .prepare(
      `SELECT al.*, u.full_name AS user_name, u.email AS user_email
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.user_id
       ORDER BY al.created_at DESC LIMIT 250`
    )
    .all();
  res.json({ logs });
});

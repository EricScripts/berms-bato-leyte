import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/connection.js';
import { CONFIG, nowManilaISO } from '../config.js';
import { generateSessionToken, hashSecret, hashToken, verifySecret } from '../utils/crypto.js';
import { logAudit, requireAuth } from '../middleware/auth.js';

export const authRouter = Router();

const registerSchema = z.object({
  role: z.enum(['resident', 'responder']),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Valid email address is required').max(190),
  phone: z.string().trim().min(7, 'Valid phone number is required').max(40),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  privacyConsent: z.boolean().refine((v) => v === true, 'You must accept the Data Privacy Notice (RA 10173).'),
  barangayId: z.number().int().positive().optional().nullable(),
  addressDetails: z.string().trim().max(255).optional().nullable(),
  agencyId: z.number().int().positive().optional().nullable(),
  badgeNumber: z.string().trim().max(60).optional().nullable(),
  positionTitle: z.string().trim().max(120).optional().nullable(),
});

authRouter.post('/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const data = parsed.data;
  const db = getDb();
  const emailLower = data.email.toLowerCase();

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(emailLower);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  if (data.role === 'responder' && !data.agencyId) {
    res.status(400).json({ error: 'Responders must select their emergency response agency.' });
    return;
  }

  const now = nowManilaISO();
  const roleRow = db.prepare('SELECT id FROM roles WHERE name = ?').get(data.role) as { id: number } | undefined;
  if (!roleRow) {
    res.status(500).json({ error: 'System role configuration missing.' });
    return;
  }

  const passwordHash = hashSecret(data.password);
  const initialStatus = data.role === 'responder' ? 'pending' : 'active';

  const createdUserId = withTransaction(db, () => {
    const userRes = db
      .prepare(
        `INSERT INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(roleRow.id, data.fullName, emailLower, data.phone, passwordHash, initialStatus, now, now, now);

    const userId = Number(userRes.lastInsertRowid);

    if (data.role === 'resident') {
      db.prepare(
        `INSERT INTO residents (user_id, barangay_id, address_details, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(userId, data.barangayId ?? null, data.addressDetails ?? null, now, now);
    } else {
      const agency = db.prepare('SELECT id FROM emergency_agencies WHERE id = ?').get(data.agencyId!);
      if (!agency) {
        throw new Error('Selected agency does not exist.');
      }
      db.prepare(
        `INSERT INTO responders (user_id, agency_id, badge_number, position_title, availability_status, is_approved, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'available', 0, ?, ?)`
      ).run(userId, data.agencyId!, data.badgeNumber ?? null, data.positionTitle ?? null, now, now);
    }

    logAudit(db, {
      userId,
      action: 'USER_REGISTERED',
      entityType: 'user',
      entityId: userId,
      details: { role: data.role, status: initialStatus },
      ipAddress: req.ip,
    });

    return userId;
  });

  if (data.role === 'responder') {
    res.status(201).json({
      message:
        'Responder registration submitted. An authorized BERMS administrator must approve your account before you can sign in.',
      requiresApproval: true,
      userId: createdUserId,
    });
    return;
  }

  // Auto-login resident on registration
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = nowManilaISO(new Date(Date.now() + CONFIG.sessionTtlHours * 3600 * 1000));
  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(createdUserId, tokenHash, expiresAt, req.ip ?? null, req.headers['user-agent'] ?? null, now);

  res.cookie('berms_session', rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.nodeEnv === 'production',
    maxAge: CONFIG.sessionTtlHours * 3600 * 1000,
  });

  res.status(201).json({
    message: 'Resident account created successfully.',
    token: rawToken,
    user: {
      id: createdUserId,
      role: 'resident',
      fullName: data.fullName,
      email: emailLower,
      phone: data.phone,
      status: 'active',
      agencyId: null,
      agencyCode: null,
      agencyShortName: null,
      isResponderApproved: false,
      availabilityStatus: null,
    },
  });
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

authRouter.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }

  const db = getDb();
  const emailLower = parsed.data.email.toLowerCase();
  const row = db
    .prepare(
      `SELECT
        u.id, u.full_name, u.email, u.phone, u.password_hash, u.status,
        r.name AS role,
        resp.agency_id, resp.is_approved, resp.availability_status,
        ea.code AS agency_code, ea.short_name AS agency_short_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN responders resp ON resp.user_id = u.id
       LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
       WHERE u.email = ?`
    )
    .get(emailLower) as Record<string, unknown> | undefined;

  if (!row || !verifySecret(parsed.data.password, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (row.status === 'pending') {
    res.status(403).json({
      error: 'Your responder account is pending administrator approval. Please contact the Municipal Administrator.',
    });
    return;
  }
  if (row.status === 'suspended') {
    res.status(403).json({ error: 'Your account has been suspended.' });
    return;
  }
  if (row.role === 'responder' && !row.is_approved) {
    res.status(403).json({ error: 'Your responder credentials are awaiting administrator approval.' });
    return;
  }

  const now = nowManilaISO();
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = nowManilaISO(new Date(Date.now() + CONFIG.sessionTtlHours * 3600 * 1000));

  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(Number(row.id), tokenHash, expiresAt, req.ip ?? null, req.headers['user-agent'] ?? null, now);

  logAudit(db, {
    userId: Number(row.id),
    action: 'USER_LOGIN',
    entityType: 'session',
    entityId: Number(row.id),
    ipAddress: req.ip,
  });

  res.cookie('berms_session', rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.nodeEnv === 'production',
    maxAge: CONFIG.sessionTtlHours * 3600 * 1000,
  });

  res.json({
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

authRouter.post('/logout', requireAuth, (req, res) => {
  const db = getDb();
  if (req.sessionToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(req.sessionToken));
  }
  logAudit(db, {
    userId: req.user!.id,
    action: 'USER_LOGOUT',
    entityType: 'session',
    entityId: req.user!.id,
    ipAddress: req.ip,
  });
  res.clearCookie('berms_session');
  res.json({ message: 'Signed out successfully.' });
});

authRouter.get('/me', requireAuth, (req, res) => {
  const db = getDb();
  let residentProfile = null;
  if (req.user!.role === 'resident') {
    residentProfile = db
      .prepare(
        `SELECT r.barangay_id, b.name AS barangay_name, r.address_details, r.emergency_contact_name, r.emergency_contact_phone
         FROM residents r
         LEFT JOIN barangays b ON b.id = r.barangay_id
         WHERE r.user_id = ?`
      )
      .get(req.user!.id);
  }
  res.json({ user: req.user, residentProfile });
});

authRouter.patch('/responder-availability', requireAuth, (req, res) => {
  if (req.user!.role !== 'responder') {
    res.status(403).json({ error: 'Only responders can update availability status.' });
    return;
  }
  const schema = z.object({
    availabilityStatus: z.enum(['available', 'on_duty', 'dispatched', 'off_duty']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid availability status.' });
    return;
  }
  const db = getDb();
  const now = nowManilaISO();
  db.prepare('UPDATE responders SET availability_status = ?, updated_at = ? WHERE user_id = ?').run(
    parsed.data.availabilityStatus,
    now,
    req.user!.id
  );
  res.json({ availabilityStatus: parsed.data.availabilityStatus });
});

import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/connection.js';
import { hashToken } from '../utils/crypto.js';
import { nowManilaISO } from '../config.js';

export type UserRole = 'resident' | 'responder' | 'admin';

export interface AuthUser {
  id: number;
  role: UserRole;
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

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.berms_session;
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 0) {
    return queryToken;
  }
  return null;
}

export function resolveUserFromToken(db: DatabaseSync, rawToken: string): AuthUser | null {
  const tokenHash = hashToken(rawToken);
  const now = nowManilaISO();
  const row = db
    .prepare(
      `SELECT
        u.id,
        r.name AS role,
        u.full_name,
        u.email,
        u.phone,
        u.status,
        s.expires_at,
        resp.agency_id,
        resp.is_approved,
        resp.availability_status,
        ea.code AS agency_code,
        ea.short_name AS agency_short_name
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      JOIN roles r ON r.id = u.role_id
      LEFT JOIN responders resp ON resp.user_id = u.id
      LEFT JOIN emergency_agencies ea ON ea.id = resp.agency_id
      WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= new Date(now).getTime()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: Number(row.id),
    role: row.role as UserRole,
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

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (token) {
    const db = getDb();
    const user = resolveUserFromToken(db, token);
    if (user && user.status === 'active') {
      req.user = user;
      req.sessionToken = token;
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const db = getDb();
  const user = resolveUserFromToken(db, token);
  if (!user) {
    res.status(401).json({ error: 'Session is invalid or expired.' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({
      error:
        user.status === 'pending'
          ? 'Your account is pending administrator approval.'
          : 'Your account has been suspended. Contact the BERMS administrator.',
    });
    return;
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    if (req.user.role === 'responder' && !req.user.isResponderApproved) {
      res.status(403).json({ error: 'Responder account is not yet approved by an administrator.' });
      return;
    }
    next();
  };
}

export function logAudit(
  db: DatabaseSync,
  params: {
    userId?: number | null;
    action: string;
    entityType: string;
    entityId?: string | number | null;
    details?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId ?? null,
    params.action,
    params.entityType,
    params.entityId != null ? String(params.entityId) : null,
    params.details ? JSON.stringify(params.details) : null,
    params.ipAddress ?? null,
    nowManilaISO()
  );
}

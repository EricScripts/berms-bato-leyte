import type { DatabaseSync } from 'node:sqlite';
import { nowManilaISO } from '../config.js';
import { broadcastEvent } from './realtime.js';
import type { UserRole } from '../middleware/auth.js';

export interface CreateNotificationInput {
  userId?: number | null;
  agencyId?: number | null;
  roleTarget?: 'resident' | 'responder' | 'admin' | 'all' | null;
  incidentId?: number | null;
  type: string;
  title: string;
  message: string;
}

export function createNotification(db: DatabaseSync, input: CreateNotificationInput): number {
  const now = nowManilaISO();
  const res = db
    .prepare(
      `INSERT INTO notifications (user_id, agency_id, role_target, incident_id, type, title, message, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      input.userId ?? null,
      input.agencyId ?? null,
      input.roleTarget ?? null,
      input.incidentId ?? null,
      input.type,
      input.title,
      input.message,
      now
    );

  const notificationId = Number(res.lastInsertRowid);
  const roles: UserRole[] | undefined =
    input.roleTarget === 'all'
      ? ['resident', 'responder', 'admin']
      : input.roleTarget
        ? [input.roleTarget]
        : undefined;

  broadcastEvent(
    'notification',
    {
      id: notificationId,
      type: input.type,
      title: input.title,
      message: input.message,
      incidentId: input.incidentId ?? null,
      agencyId: input.agencyId ?? null,
      createdAt: now,
    },
    {
      userId: input.userId ?? null,
      agencyId: input.agencyId ?? null,
      roles,
    }
  );

  return notificationId;
}

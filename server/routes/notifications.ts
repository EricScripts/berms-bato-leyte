import { Router } from 'express';
import crypto from 'node:crypto';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { addSseClient, removeSseClient } from '../services/realtime.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get('/', (req, res) => {
  const db = getDb();
  const user = req.user!;

  let rows: unknown[] = [];
  if (user.role === 'admin') {
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE user_id = ? OR role_target IN ('admin', 'all')
         ORDER BY created_at DESC LIMIT 60`
      )
      .all(user.id);
  } else if (user.role === 'responder') {
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE user_id = ? OR agency_id = ? OR role_target IN ('responder', 'all')
         ORDER BY created_at DESC LIMIT 60`
      )
      .all(user.id, user.agencyId ?? -1);
  } else {
    rows = db
      .prepare(
        `SELECT * FROM notifications
         WHERE user_id = ? OR role_target IN ('resident', 'all')
         ORDER BY created_at DESC LIMIT 40`
      )
      .all(user.id);
  }

  res.json({ notifications: rows });
});

notificationsRouter.post('/mark-read', (req, res) => {
  const db = getDb();
  const user = req.user!;
  const { id } = (req.body || {}) as { id?: number };

  if (id) {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
  } else if (user.role === 'admin') {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? OR role_target IN ('admin', 'all')`).run(user.id);
  } else if (user.role === 'responder') {
    db.prepare(
      `UPDATE notifications SET is_read = 1 WHERE user_id = ? OR agency_id = ? OR role_target IN ('responder', 'all')`
    ).run(user.id, user.agencyId ?? -1);
  } else {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? OR role_target IN ('resident', 'all')`).run(user.id);
  }

  res.json({ ok: true });
});

notificationsRouter.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const clientId = crypto.randomUUID();
  const user = req.user!;
  addSseClient({
    id: clientId,
    userId: user.id,
    role: user.role,
    agencyId: user.agencyId,
    res,
  });

  res.write(`event: connected\ndata: ${JSON.stringify({ clientId, role: user.role })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
      removeSseClient(clientId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeSseClient(clientId);
  });
});

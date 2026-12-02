import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { getManilaDateParts, nowManilaISO } from '../config.js';
import { logAudit, requireAuth, requireRole } from '../middleware/auth.js';
import { compileReportData } from '../services/reports.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireRole('admin'));

reportsRouter.get('/compile', (req, res) => {
  const defaults = getManilaDateParts();
  const year = Number(req.query.year || defaults.year);
  const month = req.query.month !== undefined ? Number(req.query.month) : defaults.month;

  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    res.status(400).json({ error: 'Invalid report year.' });
    return;
  }
  if (!Number.isInteger(month) || month < 0 || month > 12) {
    res.status(400).json({ error: 'Invalid report month (use 0 for full year, or 1-12).' });
    return;
  }

  const db = getDb();
  const report = compileReportData(db, year, month);
  res.json({ report });
});

reportsRouter.post('/snapshot', (req, res) => {
  const schema = z.object({
    year: z.number().int().min(2020).max(2100),
    month: z.number().int().min(0).max(12),
    notes: z.string().trim().max(1000).optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid snapshot parameters.' });
    return;
  }

  const db = getDb();
  const report = compileReportData(db, parsed.data.year, parsed.data.month);
  const now = nowManilaISO();
  const result = db
    .prepare(
      `INSERT INTO monthly_reports (report_month, report_year, generated_by_user_id, summary_json, notes, generated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(parsed.data.month, parsed.data.year, req.user!.id, JSON.stringify(report), parsed.data.notes ?? null, now);

  logAudit(db, {
    userId: req.user!.id,
    action: 'REPORT_SNAPSHOT_SAVED',
    entityType: 'monthly_report',
    entityId: Number(result.lastInsertRowid),
    details: { year: parsed.data.year, month: parsed.data.month },
    ipAddress: req.ip,
  });

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    generatedAt: now,
    report,
  });
});

reportsRouter.get('/snapshots', (_req, res) => {
  const db = getDb();
  const snapshots = db
    .prepare(
      `SELECT mr.id, mr.report_month, mr.report_year, mr.notes, mr.generated_at, u.full_name AS generated_by_name
       FROM monthly_reports mr
       LEFT JOIN users u ON u.id = mr.generated_by_user_id
       ORDER BY mr.generated_at DESC LIMIT 60`
    )
    .all();
  res.json({ snapshots });
});

reportsRouter.get('/snapshots/:id', (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const row = db
    .prepare(
      `SELECT mr.*, u.full_name AS generated_by_name
       FROM monthly_reports mr
       LEFT JOIN users u ON u.id = mr.generated_by_user_id
       WHERE mr.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Report snapshot not found.' });
    return;
  }

  res.json({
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

import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export const ROOT_DIR = path.resolve(process.cwd());
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads', 'incidents');

// Ensure directories exist at startup
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const CONFIG = {
  port: Number(process.env.PORT || 3001),
  nodeEnv: process.env.NODE_ENV || 'development',
  dbPath: process.env.DB_PATH || path.join(DATA_DIR, 'berms.sqlite'),
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 24),
  timezone: 'Asia/Manila',
  maxUploadBytes: 5 * 1024 * 1024, // 5 MB per file
  maxUploadFiles: 5,
  // Bootstrap Admin credentials read from environment variables (never hardcoded)
  bootstrapAdminEmail: process.env.BERMS_ADMIN_EMAIL || 'admin@bato-leyte.gov.ph',
  bootstrapAdminPassword: process.env.BERMS_ADMIN_PASSWORD || '',
  bootstrapAdminName: process.env.BERMS_ADMIN_NAME || 'BERMS System Administrator',
};

/**
 * Returns current ISO-8601 timestamp formatted with +08:00 Asia/Manila offset,
 * ensuring consistent local Bato, Leyte time in storage and reporting.
 */
export function nowManilaISO(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+08:00`;
}

export function getManilaDateParts(date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { year: get('year'), month: get('month'), day: get('day') };
}

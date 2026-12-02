import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

// Use isolated temp DB and test-only admin password for automated test suite
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'berms-test-'));
process.env.DB_PATH = path.join(tmpDir, 'berms-test.sqlite');
process.env.BERMS_ADMIN_EMAIL = 'test-admin@bato-leyte.gov.ph';
process.env.BERMS_ADMIN_PASSWORD = 'TestOnlyAdmin#2026!';

const { getDb, closeDb } = await import('../server/db/connection.js');
const { initializeSchema } = await import('../server/db/schema.js');
const { seedDatabase } = await import('../server/db/seed.js');
const { createApp } = await import('../server/index.js');
const { CONFIG } = await import('../server/config.js');

let server: Server;
let baseUrl = '';

test.before(async () => {
  const db = getDb();
  initializeSchema(db);
  seedDatabase(db);
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function jsonReq<T = any>(
  urlPath: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

test('1. Seeded database contains 32 Bato barangays, 11 categories, 5 agencies with official hotlines, and 0 fake incidents', async () => {
  const { status, data } = await jsonReq<any>('/api/public/bootstrap');
  assert.equal(status, 200);
  assert.equal(data.barangays.length, 32);
  assert.equal(data.categories.length, 11);
  assert.equal(data.agencies.length, 5);
  assert.ok(data.agencies.every((a: any) => Boolean(a.phone_number) && a.is_placeholder === 0));

  // Admin login and verify 0 fake incidents on clean start
  const loginRes = await jsonReq<any>('/api/auth/login', {
    method: 'POST',
    body: { email: CONFIG.bootstrapAdminEmail, password: CONFIG.bootstrapAdminPassword },
  });
  assert.equal(loginRes.status, 200);
  const adminToken = loginRes.data.token;

  const dashRes = await jsonReq<any>('/api/incidents/dashboard', { token: adminToken });
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.data.kpis.totalReports, 0);
});

test('2. Full emergency lifecycle: report -> auto-route -> track -> responder approval -> accept -> dispatch -> resolve -> monthly report', async () => {
  // Login as Admin
  const adminLogin = await jsonReq<any>('/api/auth/login', {
    method: 'POST',
    body: { email: CONFIG.bootstrapAdminEmail, password: CONFIG.bootstrapAdminPassword },
  });
  const adminToken = adminLogin.data.token;

  const boot = await jsonReq<any>('/api/public/bootstrap');
  const fireCat = boot.data.categories.find((c: any) => c.slug === 'fire');
  const guerreroBrgy = boot.data.barangays.find((b: any) => b.name.includes('Guerrero'));
  const bfpAgency = boot.data.agencies.find((a: any) => a.code === 'BFP');
  const pnpAgency = boot.data.agencies.find((a: any) => a.code === 'PNP');

  // Resident registers
  const resReg = await jsonReq<any>('/api/auth/register', {
    method: 'POST',
    body: {
      role: 'resident',
      fullName: 'Maria Santos',
      email: 'maria.santos@example.com',
      phone: '09171234567',
      password: 'ResidentPass#2026',
      privacyConsent: true,
      barangayId: guerreroBrgy.id,
    },
  });
  assert.equal(resReg.status, 201);
  const residentToken = resReg.data.token;

  // Resident submits Fire emergency report via FormData
  const fd = new FormData();
  fd.append('categoryId', String(fireCat.id));
  fd.append('barangayId', String(guerreroBrgy.id));
  fd.append('locationDetails', 'Near Guerrero Chapel');
  fd.append('description', 'Kitchen fire spreading to roof');
  fd.append('reporterName', 'Maria Santos');
  fd.append('reporterPhone', '09171234567');
  fd.append('affectedCount', '4');
  fd.append('latitude', '10.3292');
  fd.append('longitude', '124.7917');
  fd.append('privacyConsent', 'true');

  const submitRes = await jsonReq<any>('/api/public/incidents', {
    method: 'POST',
    body: fd,
    token: residentToken,
  });
  assert.equal(submitRes.status, 201);
  assert.match(submitRes.data.referenceNumber, /^BERMS-\d{6}-\d{4}-[A-F0-9]{4}$/);
  assert.match(submitRes.data.trackingPin, /^\d{6}$/);
  assert.ok(submitRes.data.assignedAgencies.some((a: any) => a.agencyCode === 'BFP'));
  assert.ok(submitRes.data.assignedAgencies.some((a: any) => a.agencyCode === 'MDRRMO'));

  const incidentId = submitRes.data.id;
  const refNo = submitRes.data.referenceNumber;
  const pin = submitRes.data.trackingPin;

  // Tracking fails with wrong PIN
  const badTrack = await jsonReq<any>('/api/public/incidents/track', {
    method: 'POST',
    body: { referenceNumber: refNo, trackingPin: '000000' },
  });
  assert.equal(badTrack.status, 403);

  // Tracking succeeds with valid PIN
  const goodTrack = await jsonReq<any>('/api/public/incidents/track', {
    method: 'POST',
    body: { referenceNumber: refNo, trackingPin: pin },
  });
  assert.equal(goodTrack.status, 200);
  assert.equal(goodTrack.data.incident.currentStatus, 'Assigned to Department');
  assert.ok(goodTrack.data.assignments.every((a: any) => a.acceptance_status === 'pending'));

  // Responder registers -> blocked until Admin approves
  const respReg = await jsonReq<any>('/api/auth/register', {
    method: 'POST',
    body: {
      role: 'responder',
      fullName: 'FO2 Carlos Reyes',
      email: 'carlos.bfp@bato-leyte.gov.ph',
      phone: '09189998888',
      password: 'ResponderPass#2026',
      privacyConsent: true,
      agencyId: bfpAgency.id,
      badgeNumber: 'BFP-204',
      positionTitle: 'Fire Officer 2',
    },
  });
  assert.equal(respReg.status, 201);
  assert.equal(respReg.data.requiresApproval, true);

  const blockedLogin = await jsonReq<any>('/api/auth/login', {
    method: 'POST',
    body: { email: 'carlos.bfp@bato-leyte.gov.ph', password: 'ResponderPass#2026' },
  });
  assert.equal(blockedLogin.status, 403);

  // Admin approves responder
  const approveRes = await jsonReq<any>(`/api/admin/responders/${respReg.data.userId}/approve`, {
    method: 'PATCH',
    body: { approve: true },
    token: adminToken,
  });
  assert.equal(approveRes.status, 200);

  // Responder logs in
  const respLogin = await jsonReq<any>('/api/auth/login', {
    method: 'POST',
    body: { email: 'carlos.bfp@bato-leyte.gov.ph', password: 'ResponderPass#2026' },
  });
  assert.equal(respLogin.status, 200);
  const responderToken = respLogin.data.token;

  // Responder accepts assignment
  const acceptRes = await jsonReq<any>(`/api/incidents/${incidentId}/accept`, {
    method: 'POST',
    body: {},
    token: responderToken,
  });
  assert.equal(acceptRes.status, 200);

  // Responder updates status to Dispatched -> On Site -> Resolved
  for (const step of [
    { status: 'Responder Dispatched', actionsTaken: 'Engine 1 dispatched', remarks: 'En route to Guerrero' },
    { status: 'Responder On Site', actionsTaken: 'Arrived on scene', remarks: 'Hose lines deployed' },
    { status: 'Resolved', actionsTaken: 'Fire extinguished', remarks: 'Area declared safe; no casualties' },
  ]) {
    const upd = await jsonReq<any>(`/api/incidents/${incidentId}/status`, {
      method: 'POST',
      body: step,
      token: responderToken,
    });
    assert.equal(upd.status, 200);
  }

  // Responder requests backup from PNP (example multi-agency coordination)
  const backupRes = await jsonReq<any>(`/api/incidents/${incidentId}/assign`, {
    method: 'POST',
    body: { agencyId: pnpAgency.id, assignmentType: 'backup_request', notes: 'Traffic control requested' },
    token: responderToken,
  });
  assert.equal(backupRes.status, 201);

  // Log call activity
  const callRes = await jsonReq<any>('/api/public/calls', {
    method: 'POST',
    body: {
      agencyId: bfpAgency.id,
      incidentReference: refNo,
      channel: 'tel_link_initiated',
      notes: 'Mobile call initiated by resident',
    },
    token: residentToken,
  });
  assert.equal(callRes.status, 201);

  // Verify Monthly Report reflects real database statistics
  const nowParts = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }).split('-');
  const reportYear = Number(nowParts[0]);
  const reportMonth = Number(nowParts[1]);

  const repRes = await jsonReq<any>(`/api/reports/compile?year=${reportYear}&month=${reportMonth}`, {
    token: adminToken,
  });
  assert.equal(repRes.status, 200);
  assert.equal(repRes.data.report.totals.totalIncidents, 1);
  assert.equal(repRes.data.report.totals.resolvedIncidents, 1);
  assert.equal(repRes.data.report.totals.totalResidentsAffected, 4);
  assert.equal(repRes.data.report.totals.multiAgencyIncidents, 1);
  assert.equal(repRes.data.report.byCategory[0].categoryName, 'Fire');

  // Save report snapshot
  const snapRes = await jsonReq<any>('/api/reports/snapshot', {
    method: 'POST',
    body: { year: reportYear, month: reportMonth, notes: 'Automated test verification snapshot' },
    token: adminToken,
  });
  assert.equal(snapRes.status, 201);
});

test('3. Data Privacy RA 10173: resident cannot view another user report, and unauthenticated users cannot access private dashboard', async () => {
  const unauth = await jsonReq<any>('/api/incidents/dashboard');
  assert.equal(unauth.status, 401);

  const otherReg = await jsonReq<any>('/api/auth/register', {
    method: 'POST',
    body: {
      role: 'resident',
      fullName: 'Jose Rizal',
      email: 'jose.rizal@example.com',
      phone: '09170001111',
      password: 'ResidentPass#2026',
      privacyConsent: true,
    },
  });
  assert.equal(otherReg.status, 201);

  const forbidden = await jsonReq<any>('/api/incidents/1', { token: otherReg.data.token });
  assert.equal(forbidden.status, 403);
});

# BERMS — Bato Emergency Response and Monitoring System

Full-stack emergency reporting, response coordination, real-time monitoring, and automated reporting web application for the **Municipality of Bato, Province of Leyte, Philippines**.

**Live Demo:** https://berms-bato-leyte.ericadolfo10.workers.dev

## Overview

BERMS enables residents of Bato, Leyte to report emergencies immediately from mobile or desktop devices, automatically notifies the appropriate municipal emergency response agency, lets authorized responders accept/manage incidents through a 9-stage response workflow, and compiles automated monthly and yearly reports from live database records.

## Key Features

- **Public Emergency Reporting (`/report`)**: Mobile-first reporting form with 11 emergency categories, all 32 barangays of Bato, Leyte, GPS coordinate capture, photo evidence upload, RA 10173 Data Privacy consent, configurable anonymous reporting, unique Reference Number + 6-digit Verification PIN generation, and direct agency hotlines.
- **Incident Status Tracker (`/track`)**: Live tracking across 9 workflow stages (`Report Submitted` → `Closed`) verified by Reference Number + 6-digit PIN or last 4 digits of the reporter's phone number.
- **Emergency Hotline Directory (`/hotlines`)**: Direct mobile `tel:` calling, desktop copy-to-clipboard, and call-initiation logging for MDRRMO, RHU/MHO Medical, BFP, PNP, and Philippine Coast Guard Bato.
- **Role-Based Dashboards**:
  - **Resident Dashboard (`/resident`)**: View submitted reports, notifications, and safety advisories.
  - **Responder Dashboard (`/responder`)**: Department-scoped incident queue, Accept/Decline with reason, 9-stage status updates, dispatch/arrival/resolution timestamps, backup requests, inter-agency thread, availability status, and interactive map.
  - **Administrator Operations Center (`/admin`)**: Real-time KPIs, interactive OpenStreetMap + Leaflet map of Bato, Leyte, incident reassignment, responder approval, agency & hotline management, configurable category-to-agency routing rules, safety announcements, system settings, call activity logs, and audit logs.
- **Automated Monthly & Yearly Reports (`/reports`)**: Live database analytics in `Asia/Manila` timezone, month-over-month comparisons, Recharts charts, **PDF export**, **Excel (`.xlsx`) export**, **Print view**, and saved historical snapshots.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Leaflet (OpenStreetMap), Recharts, jsPDF, SheetJS (`xlsx`)
- **Edge / Cloud Backend**: Cloudflare Workers + Hono + Cloudflare D1 (SQLite) + Workers Static Assets
- **Local / Self-Hosted Backend**: Node.js, Express 5, TypeScript, built-in `node:sqlite` (plus `server/db/schema.mysql.sql` for MySQL/MariaDB)

## Screenshots

- Live Emergency Portal: https://berms-bato-leyte.ericadolfo10.workers.dev

## Run Locally

```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend API server: `http://localhost:3001`

### Run Automated Tests

```bash
npm run typecheck
npm test
npm run build
```

## Production Deployment (Cloudflare Workers + D1)

1. Create a D1 database and update `database_id` in `wrangler.jsonc`.
2. Apply schema and seed data:
   ```bash
   npx wrangler d1 execute berms-bato-db --remote --file=worker/d1-schema.sql
   npx wrangler d1 execute berms-bato-db --remote --file=worker/d1-seed.sql
   ```
3. Configure secrets (never commit secrets to Git):
   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put BERMS_ADMIN_EMAIL
   npx wrangler secret put BERMS_ADMIN_PASSWORD
   ```
4. Build and deploy:
   ```bash
   npm run deploy:cf
   ```

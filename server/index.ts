import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG, ROOT_DIR, UPLOADS_DIR } from './config.js';
import { getDb, closeDb } from './db/connection.js';
import { initializeSchema } from './db/schema.js';
import { seedDatabase } from './db/seed.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { incidentsRouter } from './routes/incidents.js';
import { adminRouter } from './routes/admin.js';
import { reportsRouter } from './routes/reports.js';
import { notificationsRouter } from './routes/notifications.js';
import { checkUnacceptedEscalations } from './services/routing.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Serve uploaded incident photos safely (static only, no directory listing)
  app.use('/uploads/incidents', express.static(UPLOADS_DIR, { fallthrough: false }));

  // API Routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BERMS Bato, Leyte API', timezone: CONFIG.timezone });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/notifications', notificationsRouter);

  // Serve production frontend if built
  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        next();
        return;
      }
      res.sendFile('index.html', { root: distDir });
    });
  }

  // Centralized error handler (including Multer upload errors)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    res.status(400).json({ error: message });
  });

  return app;
}

// Start server when run directly
const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const db = getDb();
  initializeSchema(db);
  seedDatabase(db);

  const app = createApp();
  const server = app.listen(CONFIG.port, () => {
    console.log(`[BERMS] Server running on http://localhost:${CONFIG.port} (Timezone: ${CONFIG.timezone})`);
  });

  // Periodic escalation check every 30 seconds
  const escalationTimer = setInterval(() => {
    try {
      checkUnacceptedEscalations(db);
    } catch (err) {
      console.error('[BERMS] Escalation check error:', err);
    }
  }, 30000);

  const shutdown = () => {
    clearInterval(escalationTimer);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

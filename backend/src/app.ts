import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env.js';
import { adminAccountsRouter } from './routes/adminAccounts.js';
import { adminAuditLogsRouter } from './routes/adminAuditLogs.js';
import { adminAuthRouter } from './routes/adminAuth.js';
import { adminReportsRouter } from './routes/adminReports.js';
import { adminSettingsRouter } from './routes/adminSettings.js';
import { adminStatsRouter } from './routes/adminStats.js';
import { adminUsersRouter } from './routes/adminUsers.js';
import { authRouter } from './routes/auth.js';
import { emergencyRouter } from './routes/emergency.js';
import { incidentsRouter } from './routes/incidents.js';
import { usersRouter } from './routes/users.js';

export function createApp() {
  const env = getEnv();
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'roadalert-backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/emergency', emergencyRouter);

  // Admin routes (isolated JWT auth & RBAC)
  app.use('/api/admin/auth', adminAuthRouter);
  app.use('/api/admin/reports', adminReportsRouter);
  app.use('/api/admin/users', adminUsersRouter);
  app.use('/api/admin/audit-logs', adminAuditLogsRouter);
  app.use('/api/admin/settings', adminSettingsRouter);
  app.use('/api/admin/accounts', adminAccountsRouter);
  app.use('/api/admin', adminStatsRouter);

  return app;
}

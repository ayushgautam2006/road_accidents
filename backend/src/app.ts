import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv } from './config/env.js';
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

  return app;
}

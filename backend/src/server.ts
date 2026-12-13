import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { getEnv } from './config/env.js';
import { ensureVapidConfigured } from './services/pushService.js';
import { initSocketServer } from './services/socketService.js';

async function bootstrap() {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI);
  console.log('Connected to MongoDB');

  if (!ensureVapidConfigured()) {
    console.warn(
      'VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY not set — Web Push notifications disabled.'
    );
  }

  const app = createApp();
  const server = http.createServer(app);
  initSocketServer(server, env.CORS_ORIGIN);

  server.listen(env.PORT, () => {
    console.log(`RoadAlert backend listening on http://localhost:${env.PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

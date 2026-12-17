import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Namespace } from 'socket.io';
import { verifyAdminAccessToken } from '../middleware/adminAuth.js';
import type { IIncident } from '../models/Incident.js';

let io: SocketIOServer | null = null;
let adminNs: Namespace | null = null;

export function initSocketServer(httpServer: HttpServer, corsOrigin: string): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST', 'PATCH'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    socket.on('disconnect', () => {
      // Public client disconnected
    });
  });

  adminNs = io.of('/admin');
  adminNs.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      (socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '');
    if (!token) {
      next(new Error('Admin authentication required'));
      return;
    }
    try {
      const payload = verifyAdminAccessToken(token);
      socket.data.admin = payload;
      next();
    } catch {
      next(new Error('Invalid or expired admin token'));
    }
  });

  adminNs.on('connection', (socket) => {
    socket.on('disconnect', () => {
      // Admin client disconnected
    });
  });

  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return io;
}

export function getAdminNamespace(): Namespace | null {
  return adminNs;
}

export function emitIncidentCreated(incident: IIncident): void {
  io?.emit('incident:created', incident);
  adminNs?.emit('report:new', incident);
}

export function emitIncidentResponderJoined(incident: IIncident): void {
  io?.emit('incident:responder_joined', incident);
}

export function emitIncidentResolved(incident: IIncident): void {
  io?.emit('incident:resolved', incident);
}

export function emitIncidentRemoved(incidentId: string): void {
  io?.emit('incident:removed', { id: incidentId });
}

export function emitAdminReportReviewed(incident: IIncident): void {
  adminNs?.emit('report:reviewed', incident);
}

export function emitAdminUserBanned(payload: {
  userId: string;
  isBanned: boolean;
  reason?: string;
}): void {
  adminNs?.emit('user:banned', payload);
}

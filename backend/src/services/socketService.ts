import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type { IIncident } from '../models/Incident.js';

let io: SocketIOServer | null = null;

export function initSocketServer(httpServer: HttpServer, corsOrigin: string): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST', 'PATCH'],
    },
  });

  io.on('connection', (socket) => {
    socket.on('disconnect', () => {
      // Client disconnected
    });
  });

  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return io;
}

export function emitIncidentCreated(incident: IIncident): void {
  io?.emit('incident:created', incident);
}

export function emitIncidentResponderJoined(incident: IIncident): void {
  io?.emit('incident:responder_joined', incident);
}

export function emitIncidentResolved(incident: IIncident): void {
  io?.emit('incident:resolved', incident);
}

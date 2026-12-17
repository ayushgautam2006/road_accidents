import type { Request } from 'express';
import { AuditLog, type IAuditLog } from '../models/AuditLog.js';

export interface AuditEntryInput {
  adminId: string;
  adminEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip: string;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export async function recordAuditLog(entry: AuditEntryInput): Promise<IAuditLog> {
  return AuditLog.create({
    adminId: entry.adminId,
    adminEmail: entry.adminEmail,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    before: entry.before ?? null,
    after: entry.after ?? null,
    ip: entry.ip,
    timestamp: new Date(),
  });
}

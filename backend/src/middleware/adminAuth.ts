import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import type { AdminRole } from '../models/AdminUser.js';
import { extractBearerToken } from './auth.js';

export const ADMIN_JWT_AUDIENCE = 'roadalert-admin';
export const ADMIN_REFRESH_COOKIE = 'roadalert_admin_refresh';

export interface AdminAuthPayload {
  adminId: string;
  email: string;
  name: string;
  role: AdminRole;
}

export interface AdminAuthenticatedRequest extends Request {
  admin?: AdminAuthPayload;
}

function getAdminAccessSecret(override?: string): string {
  if (override) return override;
  const env = getEnv();
  if (!env.ADMIN_JWT_SECRET) {
    throw new Error('ADMIN_JWT_SECRET is not configured');
  }
  return env.ADMIN_JWT_SECRET;
}

function getAdminRefreshSecret(override?: string): string {
  if (override) return override;
  const env = getEnv();
  const secret = env.ADMIN_REFRESH_SECRET ?? env.ADMIN_JWT_SECRET;
  if (!secret) {
    throw new Error('ADMIN_REFRESH_SECRET is not configured');
  }
  return secret;
}

export function signAdminAccessToken(
  payload: AdminAuthPayload,
  secret?: string,
  expiresIn?: string
): string {
  const resolvedSecret = getAdminAccessSecret(secret);
  const resolvedExpires = (expiresIn ?? getEnv().ADMIN_JWT_EXPIRES_IN ?? '15m') as SignOptions['expiresIn'];
  return jwt.sign(payload, resolvedSecret, {
    expiresIn: resolvedExpires,
    audience: ADMIN_JWT_AUDIENCE,
  });
}

export function signAdminRefreshToken(
  payload: AdminAuthPayload,
  secret?: string,
  expiresIn?: string
): string {
  const resolvedSecret = getAdminRefreshSecret(secret);
  const resolvedExpires = (expiresIn ?? getEnv().ADMIN_REFRESH_EXPIRES_IN ?? '7d') as SignOptions['expiresIn'];
  return jwt.sign(payload, resolvedSecret, {
    expiresIn: resolvedExpires,
    audience: ADMIN_JWT_AUDIENCE,
  });
}

export function verifyAdminAccessToken(token: string, secret?: string): AdminAuthPayload {
  const decoded = jwt.verify(token, getAdminAccessSecret(secret), {
    audience: ADMIN_JWT_AUDIENCE,
  });
  if (
    typeof decoded === 'string' ||
    !decoded.adminId ||
    !decoded.email ||
    !decoded.name ||
    !decoded.role
  ) {
    throw new Error('Invalid admin token payload');
  }
  return {
    adminId: String(decoded.adminId),
    email: String(decoded.email),
    name: String(decoded.name),
    role: decoded.role as AdminRole,
  };
}

export function verifyAdminRefreshToken(token: string, secret?: string): AdminAuthPayload {
  const decoded = jwt.verify(token, getAdminRefreshSecret(secret), {
    audience: ADMIN_JWT_AUDIENCE,
  });
  if (
    typeof decoded === 'string' ||
    !decoded.adminId ||
    !decoded.email ||
    !decoded.name ||
    !decoded.role
  ) {
    throw new Error('Invalid admin refresh token payload');
  }
  return {
    adminId: String(decoded.adminId),
    email: String(decoded.email),
    name: String(decoded.name),
    role: decoded.role as AdminRole,
  };
}

export function requireAdminAuth(
  req: AdminAuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Admin authentication required' });
    return;
  }

  try {
    req.admin = verifyAdminAccessToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired admin token' });
  }
}

export function requireRole(...allowedRoles: AdminRole[]) {
  return (req: AdminAuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      res.status(401).json({ error: 'Admin authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.admin.role)) {
      res.status(403).json({ error: 'Insufficient role permissions' });
      return;
    }
    next();
  };
}

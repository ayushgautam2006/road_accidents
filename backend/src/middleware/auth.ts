import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { getEnv } from '../config/env.js';

export interface AuthPayload {
  userId: string;
  email: string;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

export function signAuthToken(payload: AuthPayload, secret?: string, expiresIn?: string): string {
  const env = secret ? null : getEnv();
  const resolvedSecret = secret ?? env!.JWT_SECRET;
  const resolvedExpires = (expiresIn ?? env?.JWT_EXPIRES_IN ?? '7d') as SignOptions['expiresIn'];
  return jwt.sign(payload, resolvedSecret, { expiresIn: resolvedExpires });
}

export function verifyAuthToken(token: string, secret?: string): AuthPayload {
  const resolvedSecret = secret ?? getEnv().JWT_SECRET;
  const decoded = jwt.verify(token, resolvedSecret);
  if (typeof decoded === 'string' || !decoded.userId || !decoded.email || !decoded.name) {
    throw new Error('Invalid token payload');
  }
  return {
    userId: String(decoded.userId),
    email: String(decoded.email),
    name: String(decoded.name),
  };
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token.trim();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    req.user = verifyAuthToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

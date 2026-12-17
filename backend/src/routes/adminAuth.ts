import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { z } from 'zod';
import { getEnv } from '../config/env.js';
import {
  ADMIN_REFRESH_COOKIE,
  requireAdminAuth,
  requireRole,
  signAdminAccessToken,
  signAdminRefreshToken,
  verifyAdminRefreshToken,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { createIpRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import { AdminUser, type IAdminUser } from '../models/AdminUser.js';

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export const adminLoginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
  totpCode: z.string().trim().length(6).optional(),
});

const totpEnableSchema = z.object({
  totpCode: z.string().trim().length(6),
});

/**
 * Pure helper for account lockout state transitions (unit-tested).
 */
export function isAccountLocked(
  admin: Pick<IAdminUser, 'lockedUntil'>,
  now: Date = new Date()
): boolean {
  return Boolean(admin.lockedUntil && admin.lockedUntil.getTime() > now.getTime());
}

export function applyFailedLoginAttempt(
  admin: Pick<IAdminUser, 'failedLoginAttempts' | 'lockedUntil'>,
  now: Date = new Date()
): { locked: boolean; failedLoginAttempts: number; lockedUntil: Date | null } {
  const attempts = (admin.failedLoginAttempts ?? 0) + 1;
  const locked = attempts >= MAX_FAILED_LOGINS;
  const lockedUntil = locked ? new Date(now.getTime() + LOCKOUT_DURATION_MS) : null;
  admin.failedLoginAttempts = attempts;
  admin.lockedUntil = lockedUntil;
  return { locked, failedLoginAttempts: attempts, lockedUntil };
}

export const adminAuthRouter = Router();

const loginRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
});

adminAuthRouter.post(
  '/login',
  loginRateLimiter,
  validateBody(adminLoginSchema),
  async (req, res: Response) => {
    try {
      const { email, password, totpCode } = req.body;
      const admin = await AdminUser.findOne({ email });
      if (!admin || !admin.isActive) {
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }

      if (isAccountLocked(admin)) {
        res.status(423).json({
          error: 'Account locked due to too many failed login attempts. Try again in 15 minutes.',
          lockedUntil: admin.lockedUntil,
        });
        return;
      }

      const validPassword = await bcrypt.compare(password, admin.passwordHash);
      if (!validPassword) {
        const result = applyFailedLoginAttempt(admin);
        await admin.save();
        if (result.locked) {
          res.status(423).json({
            error: 'Account locked for 15 minutes after 5 failed login attempts.',
            lockedUntil: result.lockedUntil,
          });
          return;
        }
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }

      if (admin.totpEnabled) {
        if (!totpCode || !admin.totpSecret) {
          res.status(401).json({ error: 'TOTP 2FA code required', totpRequired: true });
          return;
        }
        const totpResult = verifySync({ token: totpCode, secret: admin.totpSecret });
        if (!totpResult.valid) {
          const result = applyFailedLoginAttempt(admin);
          await admin.save();
          if (result.locked) {
            res.status(423).json({ error: 'Account locked for 15 minutes.' });
            return;
          }
          res.status(401).json({ error: 'Invalid TOTP 2FA code' });
          return;
        }
      }

      admin.failedLoginAttempts = 0;
      admin.lockedUntil = null;
      admin.lastLoginAt = new Date();
      await admin.save();

      const payload = {
        adminId: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      };

      const accessToken = signAdminAccessToken(payload);
      const refreshToken = signAdminRefreshToken(payload);
      const isProd = getEnv().NODE_ENV === 'production';

      res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: '/api/admin/auth',
      });

      res.json({
        accessToken,
        admin: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          totpEnabled: admin.totpEnabled,
        },
      });
    } catch (err) {
      console.error('Admin login error:', err);
      res.status(500).json({ error: 'Failed to authenticate admin' });
    }
  }
);

adminAuthRouter.post('/refresh', async (req, res: Response) => {
  try {
    const refreshToken = req.cookies?.[ADMIN_REFRESH_COOKIE];
    if (!refreshToken) {
      res.status(401).json({ error: 'Refresh token missing' });
      return;
    }

    const decoded = verifyAdminRefreshToken(refreshToken);
    const admin = await AdminUser.findById(decoded.adminId);
    if (!admin || !admin.isActive) {
      res.status(401).json({ error: 'Admin account inactive or not found' });
      return;
    }

    const accessToken = signAdminAccessToken({
      adminId: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
    });

    res.json({ accessToken });
  } catch {
    res.status(401).json({ error: 'Invalid or expired refresh token' });
  }
});

adminAuthRouter.post('/logout', (_req, res: Response) => {
  res.clearCookie(ADMIN_REFRESH_COOKIE, { path: '/api/admin/auth' });
  res.json({ loggedOut: true });
});

adminAuthRouter.post(
  '/totp/setup',
  requireAdminAuth,
  requireRole('superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const admin = await AdminUser.findById(req.admin!.adminId);
      if (!admin) {
        res.status(404).json({ error: 'Admin not found' });
        return;
      }

      const secret = generateSecret();
      const otpauthUrl = generateURI({
        issuer: 'RoadAlert Admin',
        label: admin.email,
        secret,
      });
      admin.totpSecret = secret;
      await admin.save();

      res.json({ secret, otpauthUrl });
    } catch (err) {
      console.error('TOTP setup error:', err);
      res.status(500).json({ error: 'Failed to setup TOTP' });
    }
  }
);

adminAuthRouter.post(
  '/totp/enable',
  requireAdminAuth,
  requireRole('superadmin'),
  validateBody(totpEnableSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const admin = await AdminUser.findById(req.admin!.adminId);
      if (!admin || !admin.totpSecret) {
        res.status(400).json({ error: 'TOTP setup must be initiated first' });
        return;
      }

      const totpResult = verifySync({
        token: req.body.totpCode,
        secret: admin.totpSecret,
      });
      if (!totpResult.valid) {
        res.status(400).json({ error: 'Invalid TOTP verification code' });
        return;
      }

      admin.totpEnabled = true;
      await admin.save();
      res.json({ totpEnabled: true });
    } catch (err) {
      console.error('TOTP enable error:', err);
      res.status(500).json({ error: 'Failed to enable TOTP' });
    }
  }
);

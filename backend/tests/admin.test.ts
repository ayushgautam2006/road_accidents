import type { NextFunction, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  requireRole,
  signAdminAccessToken,
  verifyAdminAccessToken,
  type AdminAuthenticatedRequest,
} from '../src/middleware/adminAuth.js';
import { signAuthToken } from '../src/middleware/auth.js';
import { AuditLog } from '../src/models/AuditLog.js';
import {
  applyFailedLoginAttempt,
  isAccountLocked,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGINS,
} from '../src/routes/adminAuth.js';
import { bulkReportsSchema, reviewReportSchema } from '../src/routes/adminReports.js';
import { recordAuditLog } from '../src/services/auditService.js';
import { maskPhone } from '../src/services/piiService.js';
import { computePriorityScore } from '../src/services/priorityScoreService.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

describe('Admin JWT & RBAC', () => {
  const adminSecret = 'admin-secret-key-at-least-32-chars-long';
  const publicSecret = 'public-secret-key-at-least-32-chars-long';

  it('rejects public user JWTs on admin verification', () => {
    const publicToken = signAuthToken(
      { userId: 'u1', email: 'user@roadalert.in', name: 'User' },
      publicSecret
    );
    expect(() => verifyAdminAccessToken(publicToken, adminSecret)).toThrow();
  });

  it('verifies admin access token with roadalert-admin audience', () => {
    const token = signAdminAccessToken(
      {
        adminId: 'a1',
        email: 'mod@roadalert.in',
        name: 'Mod',
        role: 'moderator',
      },
      adminSecret,
      '15m'
    );
    const decoded = verifyAdminAccessToken(token, adminSecret);
    expect(decoded.role).toBe('moderator');
    expect(decoded.adminId).toBe('a1');
  });

  it('enforces RBAC: analyst gets 403 on moderator/superadmin writes', () => {
    const req = {
      admin: { adminId: 'a1', email: 'analyst@roadalert.in', name: 'Analyst', role: 'analyst' },
    } as AdminAuthenticatedRequest;

    // Analyst allowed on read routes
    const resRead = createMockRes();
    const nextRead = vi.fn() as unknown as NextFunction;
    requireRole('analyst', 'moderator', 'superadmin')(req, resRead, nextRead);
    expect(nextRead).toHaveBeenCalledTimes(1);

    // Analyst blocked on moderator write routes
    const resWrite = createMockRes();
    const nextWrite = vi.fn() as unknown as NextFunction;
    requireRole('moderator', 'superadmin')(req, resWrite, nextWrite);
    expect(nextWrite).not.toHaveBeenCalled();
    expect(resWrite.statusCode).toBe(403);

    // Moderator blocked on superadmin routes
    const modReq = {
      admin: { adminId: 'a2', email: 'mod@roadalert.in', name: 'Mod', role: 'moderator' },
    } as AdminAuthenticatedRequest;
    const resSuper = createMockRes();
    const nextSuper = vi.fn() as unknown as NextFunction;
    requireRole('superadmin')(modReq, resSuper, nextSuper);
    expect(nextSuper).not.toHaveBeenCalled();
    expect(resSuper.statusCode).toBe(403);
  });
});

describe('Admin Lockout', () => {
  it('locks account for 15 minutes after 5 failed login attempts', () => {
    const admin = { failedLoginAttempts: 0, lockedUntil: null as Date | null };
    const now = new Date('2026-12-18T10:00:00Z');

    for (let i = 1; i < MAX_FAILED_LOGINS; i++) {
      const res = applyFailedLoginAttempt(admin, now);
      expect(res.locked).toBe(false);
    }

    const fifth = applyFailedLoginAttempt(admin, now);
    expect(fifth.locked).toBe(true);
    expect(fifth.failedLoginAttempts).toBe(5);
    expect(fifth.lockedUntil?.getTime()).toBe(now.getTime() + LOCKOUT_DURATION_MS);
    expect(isAccountLocked(admin, new Date(now.getTime() + 60_000))).toBe(true);
    expect(isAccountLocked(admin, new Date(now.getTime() + LOCKOUT_DURATION_MS + 1))).toBe(false);
  });
});

describe('Priority Score', () => {
  it('computes 0-100 score and lets adminSeverity override reporter severity', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    const lowScore = computePriorityScore({
      severity: 'low',
      confirmations: 0,
      denials: 3,
      respondersCount: 0,
      reporterTrustScore: 10,
      hasPhoto: false,
      createdAt: new Date('2026-12-16T12:00:00Z'),
      now,
    });

    const overriddenScore = computePriorityScore({
      severity: 'low',
      adminSeverity: 'critical',
      confirmations: 4,
      denials: 0,
      respondersCount: 2,
      reporterTrustScore: 90,
      hasPhoto: true,
      createdAt: now,
      now,
    });

    expect(lowScore).toBeGreaterThanOrEqual(0);
    expect(lowScore).toBeLessThan(30);
    expect(overriddenScore).toBeGreaterThan(80);
    expect(overriddenScore).toBeLessThanOrEqual(100);
  });
});

describe('Review Validation & Bulk Limits', () => {
  it('requires notes when rejecting or overriding severity', () => {
    expect(reviewReportSchema.safeParse({ reviewStatus: 'rejected' }).success).toBe(false);
    expect(
      reviewReportSchema.safeParse({ reviewStatus: 'approved', adminSeverity: 'critical' }).success
    ).toBe(false);
    expect(
      reviewReportSchema.safeParse({
        reviewStatus: 'rejected',
        notes: 'Duplicate report from same junction',
      }).success
    ).toBe(true);
  });

  it('enforces max 100 IDs on bulk actions', () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    expect(bulkReportsSchema.safeParse({ ids: tooMany, action: 'approve' }).success).toBe(false);
    expect(
      bulkReportsSchema.safeParse({ ids: ['id-1', 'id-2'], action: 'flag', flag: 'duplicate' })
        .success
    ).toBe(true);
  });
});

describe('PII Masking & Audit Log Creation', () => {
  it('masks phone numbers for analyst and moderator but not superadmin', () => {
    expect(maskPhone('+91 9876543212', 'analyst')).toBe('+91 98••••••12');
    expect(maskPhone('+91 9876543212', 'moderator')).toBe('+91 98••••••12');
    expect(maskPhone('+91 9876543212', 'superadmin')).toBe('+91 9876543212');
    expect(maskPhone(undefined, 'analyst')).toBeUndefined();
  });

  it('records append-only audit log with before/after diff and IP', async () => {
    const createSpy = vi.spyOn(AuditLog, 'create').mockResolvedValueOnce({} as never);

    await recordAuditLog({
      adminId: 'admin-1',
      adminEmail: 'mod@roadalert.in',
      action: 'report.review',
      targetType: 'incident',
      targetId: 'inc-1',
      before: { reviewStatus: 'pending' },
      after: { reviewStatus: 'approved' },
      ip: '127.0.0.1',
    });

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'admin-1',
        action: 'report.review',
        targetType: 'incident',
        targetId: 'inc-1',
        before: { reviewStatus: 'pending' },
        after: { reviewStatus: 'approved' },
        ip: '127.0.0.1',
      })
    );
  });
});

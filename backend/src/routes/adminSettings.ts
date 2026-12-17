import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { validateBody } from '../middleware/validate.js';
import { extractClientIp, recordAuditLog } from '../services/auditService.js';
import { getSettings, updateSettings } from '../services/settingsService.js';

export const adminSettingsRouter = Router();
adminSettingsRouter.use(requireAdminAuth);

const updateSettingsSchema = z.object({
  notificationRadiusKm: z.number().min(0.5).max(100).optional(),
  incidentExpiryHours: z.number().int().min(1).max(720).optional(),
  confirmationsThreshold: z.number().int().min(1).max(100).optional(),
  denialsThreshold: z.number().int().min(1).max(100).optional(),
  shadowBanTrustThreshold: z.number().min(0).max(100).optional(),
});

adminSettingsRouter.get(
  '/',
  requireRole('superadmin'),
  async (_req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const settings = await getSettings();
      res.json({ settings });
    } catch (err) {
      console.error('Get settings error:', err);
      res.status(500).json({ error: 'Failed to load settings' });
    }
  }
);

adminSettingsRouter.patch(
  '/',
  requireRole('superadmin'),
  validateBody(updateSettingsSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const { before, after } = await updateSettings(req.body);

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'settings.update',
        targetType: 'settings',
        targetId: 'global',
        before: before as unknown as Record<string, unknown>,
        after: after as unknown as Record<string, unknown>,
        ip: extractClientIp(req),
      });

      res.json({ settings: after });
    } catch (err) {
      console.error('Update settings error:', err);
      res.status(500).json({ error: 'Failed to update settings' });
    }
  }
);

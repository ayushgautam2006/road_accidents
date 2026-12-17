import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { validateBody } from '../middleware/validate.js';
import { AdminUser } from '../models/AdminUser.js';
import { extractClientIp, recordAuditLog } from '../services/auditService.js';

export const adminAccountsRouter = Router();
adminAccountsRouter.use(requireAdminAuth);
adminAccountsRouter.use(requireRole('superadmin'));

const createAdminAccountSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  name: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(128),
  role: z.enum(['superadmin', 'moderator', 'analyst']),
});

const updateAdminAccountSchema = z.object({
  role: z.enum(['superadmin', 'moderator', 'analyst']).optional(),
  isActive: z.boolean().optional(),
});

adminAccountsRouter.get('/', async (_req, res: Response) => {
  const accounts = await AdminUser.find().select('-passwordHash -totpSecret').sort({ createdAt: -1 });
  res.json({ accounts });
});

adminAccountsRouter.post(
  '/',
  validateBody(createAdminAccountSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const { email, name, password, role } = req.body;
      const existing = await AdminUser.findOne({ email });
      if (existing) {
        res.status(409).json({ error: 'Admin email already exists' });
        return;
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const created = await AdminUser.create({ email, name, passwordHash, role, isActive: true });

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'admin_account.create',
        targetType: 'admin_user',
        targetId: created.id,
        before: null,
        after: { email: created.email, role: created.role },
        ip: extractClientIp(req),
      });

      res.status(201).json({
        account: {
          id: created.id,
          email: created.email,
          name: created.name,
          role: created.role,
          isActive: created.isActive,
        },
      });
    } catch (err) {
      console.error('Create admin account error:', err);
      res.status(500).json({ error: 'Failed to create admin account' });
    }
  }
);

adminAccountsRouter.patch(
  '/:id',
  validateBody(updateAdminAccountSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid admin account ID' });
        return;
      }

      const account = await AdminUser.findById(id).select('-passwordHash -totpSecret');
      if (!account) {
        res.status(404).json({ error: 'Admin account not found' });
        return;
      }

      const before = { role: account.role, isActive: account.isActive };
      if (req.body.role !== undefined) account.role = req.body.role;
      if (req.body.isActive !== undefined) account.isActive = req.body.isActive;
      await account.save();

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'admin_account.update',
        targetType: 'admin_user',
        targetId: account.id,
        before,
        after: { role: account.role, isActive: account.isActive },
        ip: extractClientIp(req),
      });

      res.json({ account });
    } catch (err) {
      console.error('Update admin account error:', err);
      res.status(500).json({ error: 'Failed to update admin account' });
    }
  }
);

import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { validateBody } from '../middleware/validate.js';
import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { extractClientIp, recordAuditLog } from '../services/auditService.js';
import { maskPhone } from '../services/piiService.js';
import { emitAdminUserBanned } from '../services/socketService.js';

export const adminUsersRouter = Router();
adminUsersRouter.use(requireAdminAuth);

const updateUserAdminSchema = z.object({
  isBanned: z.boolean().optional(),
  bannedReason: z.string().trim().max(500).optional(),
  trustScore: z.number().min(0).max(100).optional(),
});

adminUsersRouter.get(
  '/',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const filter: Record<string, unknown> = {};
      if (req.query.q) {
        const q = String(req.query.q).trim();
        filter.$or = [
          { phone: { $regex: q, $options: 'i' } },
          { email: { $regex: q, $options: 'i' } },
          { name: { $regex: q, $options: 'i' } },
        ];
      }
      if (req.query.banned === 'true') filter.isBanned = true;
      if (req.query.banned === 'false') filter.isBanned = false;

      if (req.query.minTrust !== undefined || req.query.maxTrust !== undefined) {
        const trustFilter: Record<string, number> = {};
        if (req.query.minTrust !== undefined) trustFilter.$gte = Number(req.query.minTrust);
        if (req.query.maxTrust !== undefined) trustFilter.$lte = Number(req.query.maxTrust);
        filter.trustScore = trustFilter;
      }

      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
      const users = await User.find(filter)
        .select('-passwordHash -pushSubscriptions')
        .sort({ createdAt: -1 })
        .limit(limit);

      res.json({
        users: users.map((u) => {
          const obj = u.toObject();
          obj.phone = maskPhone(obj.phone, req.admin!.role);
          return obj;
        }),
      });
    } catch (err) {
      console.error('Admin list users error:', err);
      res.status(500).json({ error: 'Failed to load users' });
    }
  }
);

adminUsersRouter.get(
  '/:id',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid user ID' });
        return;
      }

      const user = await User.findById(id).select('-passwordHash -pushSubscriptions');
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const [totalReports, approvedReports, rejectedReports, recentReports] = await Promise.all([
        Incident.countDocuments({ reporter: user._id }),
        Incident.countDocuments({ reporter: user._id, reviewStatus: 'approved' }),
        Incident.countDocuments({ reporter: user._id, reviewStatus: 'rejected' }),
        Incident.find({ reporter: user._id })
          .sort({ createdAt: -1 })
          .limit(20)
          .select('type severity adminSeverity reviewStatus status description createdAt'),
      ]);

      const userObj = user.toObject();
      userObj.phone = maskPhone(userObj.phone, req.admin!.role);

      res.json({
        user: userObj,
        stats: { totalReports, approvedReports, rejectedReports },
        recentReports,
      });
    } catch (err) {
      console.error('Admin get user error:', err);
      res.status(500).json({ error: 'Failed to load user details' });
    }
  }
);

adminUsersRouter.patch(
  '/:id',
  requireRole('moderator', 'superadmin'),
  validateBody(updateUserAdminSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid user ID' });
        return;
      }

      const user = await User.findById(id).select('-passwordHash -pushSubscriptions');
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const before = {
        isBanned: user.isBanned,
        bannedReason: user.bannedReason ?? null,
        trustScore: user.trustScore,
      };

      const { isBanned, bannedReason, trustScore } = req.body;
      if (isBanned !== undefined) {
        user.isBanned = isBanned;
        user.bannedAt = isBanned ? new Date() : undefined;
        user.bannedReason = isBanned ? bannedReason ?? 'Banned by moderator' : undefined;
      }
      if (trustScore !== undefined) {
        user.trustScore = trustScore;
      }

      await user.save();

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: isBanned !== undefined ? (isBanned ? 'user.ban' : 'user.unban') : 'user.trust_adjust',
        targetType: 'user',
        targetId: user.id,
        before,
        after: {
          isBanned: user.isBanned,
          bannedReason: user.bannedReason ?? null,
          trustScore: user.trustScore,
        },
        ip: extractClientIp(req),
      });

      if (isBanned !== undefined) {
        emitAdminUserBanned({
          userId: user.id,
          isBanned: user.isBanned,
          reason: user.bannedReason,
        });
      }

      const userObj = user.toObject();
      userObj.phone = maskPhone(userObj.phone, req.admin!.role);
      res.json({ user: userObj });
    } catch (err) {
      console.error('Admin update user error:', err);
      res.status(500).json({ error: 'Failed to update user' });
    }
  }
);

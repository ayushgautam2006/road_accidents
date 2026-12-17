import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { AuditLog } from '../models/AuditLog.js';

export const adminAuditLogsRouter = Router();
adminAuditLogsRouter.use(requireAdminAuth);

// Append-only: only GET is exposed (superadmin only).
adminAuditLogsRouter.get(
  '/',
  requireRole('superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const filter: Record<string, unknown> = {};
      if (req.query.adminId && mongoose.isValidObjectId(String(req.query.adminId))) {
        filter.adminId = new mongoose.Types.ObjectId(String(req.query.adminId));
      }
      if (req.query.action) filter.action = String(req.query.action);
      if (req.query.targetType) filter.targetType = String(req.query.targetType);
      if (req.query.targetId) filter.targetId = String(req.query.targetId);

      if (req.query.from || req.query.to) {
        const ts: Record<string, Date> = {};
        if (req.query.from) ts.$gte = new Date(String(req.query.from));
        if (req.query.to) ts.$lte = new Date(String(req.query.to));
        filter.timestamp = ts;
      }

      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const page = Math.max(1, Number(req.query.page) || 1);
      const skip = (page - 1) * limit;

      const [logs, total] = await Promise.all([
        AuditLog.find(filter).sort({ timestamp: -1 }).skip(skip).limit(limit),
        AuditLog.countDocuments(filter),
      ]);

      res.json({ logs, page, limit, total });
    } catch (err) {
      console.error('Admin audit logs error:', err);
      res.status(500).json({ error: 'Failed to load audit logs' });
    }
  }
);

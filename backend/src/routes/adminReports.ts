import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { validateBody } from '../middleware/validate.js';
import { AuditLog } from '../models/AuditLog.js';
import { Incident, REPORT_FLAGS } from '../models/Incident.js';
import { User } from '../models/User.js';
import { extractClientIp, recordAuditLog } from '../services/auditService.js';
import { buildNearSphereQuery } from '../services/geoService.js';
import { maskPhone } from '../services/piiService.js';
import { computePriorityScore } from '../services/priorityScoreService.js';
import { emitAdminReportReviewed, emitIncidentRemoved } from '../services/socketService.js';

export const adminReportsRouter = Router();
adminReportsRouter.use(requireAdminAuth);

export const reviewReportSchema = z
  .object({
    reviewStatus: z.enum(['pending', 'approved', 'rejected', 'escalated']),
    adminSeverity: z.enum(['minor', 'major', 'critical']).nullable().optional(),
    flags: z.array(z.enum(REPORT_FLAGS)).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.reviewStatus === 'rejected' && (!data.notes || data.notes.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Review notes are required when rejecting a report',
      });
    }
    if (data.adminSeverity !== undefined && data.adminSeverity !== null) {
      if (!data.notes || data.notes.length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['notes'],
          message: 'Review notes are required when changing severity',
        });
      }
    }
  });

export const bulkReportsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(100),
  action: z.enum(['approve', 'reject', 'flag']),
  flag: z.enum(REPORT_FLAGS).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const mergeReportSchema = z.object({
  targetId: z.string().min(1),
});

export function buildAdminReportsFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (query.type) filter.type = query.type;
  if (query.severity) filter.severity = query.severity;
  if (query.reviewStatus) filter.reviewStatus = query.reviewStatus;
  if (query.status) filter.status = query.status;
  if (query.reporterId && mongoose.isValidObjectId(String(query.reporterId))) {
    filter.reporter = new mongoose.Types.ObjectId(String(query.reporterId));
  }

  if (query.flags) {
    const flagList = String(query.flags)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (flagList.length > 0) {
      filter.flags = { $in: flagList };
    }
  }

  if (query.hasPhoto === 'true') {
    filter.photoUrl = { $exists: true, $nin: [null, ''] };
  } else if (query.hasPhoto === 'false') {
    filter.$or = [{ photoUrl: { $exists: false } }, { photoUrl: null }, { photoUrl: '' }];
  }

  if (query.from || query.to) {
    const createdAt: Record<string, Date> = {};
    if (query.from) createdAt.$gte = new Date(String(query.from));
    if (query.to) createdAt.$lte = new Date(String(query.to));
    filter.createdAt = createdAt;
  }

  if (query.minPriority !== undefined || query.maxPriority !== undefined) {
    const priorityScore: Record<string, number> = {};
    if (query.minPriority !== undefined) priorityScore.$gte = Number(query.minPriority);
    if (query.maxPriority !== undefined) priorityScore.$lte = Number(query.maxPriority);
    filter.priorityScore = priorityScore;
  }

  if (query.bbox) {
    const parts = String(query.bbox).split(',').map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      const [minLng, minLat, maxLng, maxLat] = parts;
      filter.location = {
        $geoWithin: {
          $box: [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
        },
      };
    }
  }

  if (query.q && String(query.q).trim().length > 0) {
    filter.$text = { $search: String(query.q).trim() };
  }

  return filter;
}

adminReportsRouter.get(
  '/',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const filter = buildAdminReportsFilter(req.query as Record<string, unknown>);
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 25));
      const sortBy = String(req.query.sortBy || 'priorityScore');
      const sortOrder = String(req.query.sortOrder || 'desc') === 'asc' ? 1 : -1;

      if (req.query.cursor && mongoose.isValidObjectId(String(req.query.cursor))) {
        filter._id =
          sortOrder === -1
            ? { $lt: new mongoose.Types.ObjectId(String(req.query.cursor)) }
            : { $gt: new mongoose.Types.ObjectId(String(req.query.cursor)) };
      }

      const allowedSortFields = ['priorityScore', 'createdAt', 'severity', 'reviewStatus'];
      const resolvedSortField = allowedSortFields.includes(sortBy) ? sortBy : 'priorityScore';

      const reports = await Incident.find(filter)
        .sort({ [resolvedSortField]: sortOrder, _id: sortOrder })
        .limit(limit + 1)
        .populate('reporter', 'name email phone trustScore isBanned');

      const hasMore = reports.length > limit;
      const items = hasMore ? reports.slice(0, limit) : reports;
      const nextCursor = hasMore ? items[items.length - 1].id : null;

      res.json({
        reports: items.map((r) => {
          const obj = r.toObject();
          if (obj.reporter && typeof obj.reporter === 'object' && 'phone' in obj.reporter) {
            (obj.reporter as { phone?: string }).phone = maskPhone(
              (obj.reporter as { phone?: string }).phone,
              req.admin!.role
            );
          }
          return obj;
        }),
        nextCursor,
      });
    } catch (err) {
      console.error('Admin list reports error:', err);
      res.status(500).json({ error: 'Failed to load admin reports' });
    }
  }
);

adminReportsRouter.get(
  '/:id',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid report ID' });
        return;
      }

      const report = await Incident.findById(id).populate(
        'reporter',
        'name email phone trustScore isBanned'
      );
      if (!report) {
        res.status(404).json({ error: 'Report not found' });
        return;
      }

      const reporterId =
        report.reporter && typeof report.reporter === 'object' && '_id' in report.reporter
          ? report.reporter._id
          : report.reporter;

      const [totalReports, rejectedReports, nearbySimilar, auditHistory] = await Promise.all([
        Incident.countDocuments({ reporter: reporterId }),
        Incident.countDocuments({ reporter: reporterId, reviewStatus: 'rejected' }),
        Incident.find({
          _id: { $ne: report._id },
          location: buildNearSphereQuery(report.location.coordinates, 0.2),
        })
          .limit(10)
          .select('type severity adminSeverity reviewStatus status description createdAt location'),
        AuditLog.find({ targetType: 'incident', targetId: report.id })
          .sort({ timestamp: -1 })
          .limit(50),
      ]);

      const reportObj = report.toObject();
      if (
        reportObj.reporter &&
        typeof reportObj.reporter === 'object' &&
        'phone' in reportObj.reporter
      ) {
        (reportObj.reporter as { phone?: string }).phone = maskPhone(
          (reportObj.reporter as { phone?: string }).phone,
          req.admin!.role
        );
      }

      res.json({
        report: reportObj,
        reporterSummary: {
          id: reporterId,
          trustScore:
            reportObj.reporter && typeof reportObj.reporter === 'object' && 'trustScore' in reportObj.reporter
              ? (reportObj.reporter as { trustScore: number }).trustScore
              : 50,
          totalReports,
          rejectedReports,
        },
        votes: {
          confirmations: report.confirmations,
          denials: report.denials,
        },
        responders: report.responders,
        notificationRecipientCount: report.notificationRecipientCount,
        nearbySimilar,
        auditHistory,
      });
    } catch (err) {
      console.error('Admin get report detail error:', err);
      res.status(500).json({ error: 'Failed to load report details' });
    }
  }
);

adminReportsRouter.patch(
  '/:id/review',
  requireRole('moderator', 'superadmin'),
  validateBody(reviewReportSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid report ID' });
        return;
      }

      const report = await Incident.findById(id);
      if (!report) {
        res.status(404).json({ error: 'Report not found' });
        return;
      }

      const before = {
        reviewStatus: report.reviewStatus,
        adminSeverity: report.adminSeverity ?? null,
        flags: [...report.flags],
        reviewNotes: report.reviewNotes ?? null,
        priorityScore: report.priorityScore,
      };

      const { reviewStatus, adminSeverity, flags, notes } = req.body;
      report.reviewStatus = reviewStatus;
      if (adminSeverity !== undefined) {
        report.adminSeverity = adminSeverity;
      }
      if (flags !== undefined) {
        report.flags = flags;
      }
      if (notes !== undefined) {
        report.reviewNotes = notes;
      }
      report.reviewedBy = new mongoose.Types.ObjectId(req.admin!.adminId);
      report.reviewedAt = new Date();

      const reporter = await User.findById(report.reporter).select('trustScore');
      report.priorityScore = computePriorityScore({
        severity: report.severity,
        adminSeverity: report.adminSeverity,
        confirmations: report.confirmations,
        denials: report.denials,
        respondersCount: report.responders.length,
        reporterTrustScore: reporter?.trustScore ?? 50,
        hasPhoto: Boolean(report.photoUrl),
        createdAt: report.createdAt,
      });

      await report.save();

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'report.review',
        targetType: 'incident',
        targetId: report.id,
        before,
        after: {
          reviewStatus: report.reviewStatus,
          adminSeverity: report.adminSeverity ?? null,
          flags: report.flags,
          reviewNotes: report.reviewNotes ?? null,
          priorityScore: report.priorityScore,
        },
        ip: extractClientIp(req),
      });

      emitAdminReportReviewed(report);
      res.json({ report });
    } catch (err) {
      console.error('Admin review report error:', err);
      res.status(500).json({ error: 'Failed to review report' });
    }
  }
);

adminReportsRouter.post(
  '/bulk',
  requireRole('moderator', 'superadmin'),
  validateBody(bulkReportsSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const { ids, action, flag, notes } = req.body;
      const validIds = ids.filter((id: string) => mongoose.isValidObjectId(id));
      if (validIds.length === 0) {
        res.status(400).json({ error: 'No valid report IDs provided' });
        return;
      }

      const update: Record<string, unknown> = {
        reviewedBy: new mongoose.Types.ObjectId(req.admin!.adminId),
        reviewedAt: new Date(),
      };

      if (notes) update.reviewNotes = notes;
      if (action === 'approve') update.reviewStatus = 'approved';
      if (action === 'reject') update.reviewStatus = 'rejected';

      const result =
        action === 'flag'
          ? await Incident.updateMany(
              { _id: { $in: validIds } },
              {
                $addToSet: { flags: flag ?? 'needs_followup' },
                $set: update,
              }
            )
          : await Incident.updateMany({ _id: { $in: validIds } }, { $set: update });

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: `report.bulk_${action}`,
        targetType: 'incident',
        targetId: validIds.join(','),
        before: null,
        after: { action, flag: flag ?? null, count: result.modifiedCount },
        ip: extractClientIp(req),
      });

      res.json({ matched: result.matchedCount, modified: result.modifiedCount });
    } catch (err) {
      console.error('Bulk report action error:', err);
      res.status(500).json({ error: 'Bulk action failed' });
    }
  }
);

adminReportsRouter.post(
  '/:id/merge',
  requireRole('moderator', 'superadmin'),
  validateBody(mergeReportSchema),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const sourceId = String(req.params.id);
      const { targetId } = req.body;

      if (!mongoose.isValidObjectId(sourceId) || !mongoose.isValidObjectId(targetId)) {
        res.status(400).json({ error: 'Invalid source or target ID' });
        return;
      }
      if (sourceId === targetId) {
        res.status(400).json({ error: 'Cannot merge a report into itself' });
        return;
      }

      const [source, target] = await Promise.all([
        Incident.findById(sourceId),
        Incident.findById(targetId),
      ]);

      if (!source || !target) {
        res.status(404).json({ error: 'Source or target report not found' });
        return;
      }

      const beforeSource = {
        reviewStatus: source.reviewStatus,
        flags: [...source.flags],
        mergedInto: source.mergedInto ?? null,
      };

      target.confirmations += 1 + source.confirmations;
      await target.save();

      source.reviewStatus = 'rejected';
      source.mergedInto = target._id as mongoose.Types.ObjectId;
      if (!source.flags.includes('duplicate')) {
        source.flags.push('duplicate');
      }
      source.reviewedBy = new mongoose.Types.ObjectId(req.admin!.adminId);
      source.reviewedAt = new Date();
      source.reviewNotes = `Merged into duplicate target ${target.id}`;
      await source.save();

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'report.merge',
        targetType: 'incident',
        targetId: source.id,
        before: beforeSource,
        after: { mergedInto: target.id, reviewStatus: source.reviewStatus },
        ip: extractClientIp(req),
      });

      res.json({ source, target });
    } catch (err) {
      console.error('Merge report error:', err);
      res.status(500).json({ error: 'Failed to merge reports' });
    }
  }
);

adminReportsRouter.post(
  '/:id/verify-resolved',
  requireRole('moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!mongoose.isValidObjectId(id)) {
        res.status(400).json({ error: 'Invalid report ID' });
        return;
      }

      const report = await Incident.findById(id);
      if (!report) {
        res.status(404).json({ error: 'Report not found' });
        return;
      }

      const before = {
        status: report.status,
        reviewStatus: report.reviewStatus,
        verifiedResolved: report.verifiedResolved,
      };

      const now = new Date();
      report.status = 'resolved';
      report.resolvedAt = report.resolvedAt ?? now;
      report.verifiedResolved = true;
      report.verifiedResolvedBy = new mongoose.Types.ObjectId(req.admin!.adminId);
      report.verifiedResolvedAt = now;
      report.reviewStatus = 'approved';
      report.reviewedBy = new mongoose.Types.ObjectId(req.admin!.adminId);
      report.reviewedAt = now;
      if (req.body?.notes) {
        report.reviewNotes = String(req.body.notes).slice(0, 1000);
      }

      await report.save();

      await recordAuditLog({
        adminId: req.admin!.adminId,
        adminEmail: req.admin!.email,
        action: 'report.verify_resolved',
        targetType: 'incident',
        targetId: report.id,
        before,
        after: {
          status: report.status,
          reviewStatus: report.reviewStatus,
          verifiedResolved: report.verifiedResolved,
        },
        ip: extractClientIp(req),
      });

      emitIncidentRemoved(report.id);
      emitAdminReportReviewed(report);
      res.json({ report });
    } catch (err) {
      console.error('Verify resolved error:', err);
      res.status(500).json({ error: 'Failed to verify resolved report' });
    }
  }
);

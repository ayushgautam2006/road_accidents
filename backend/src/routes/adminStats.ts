import { Router, type Response } from 'express';
import {
  requireAdminAuth,
  requireRole,
  type AdminAuthenticatedRequest,
} from '../middleware/adminAuth.js';
import { Incident } from '../models/Incident.js';
import { maskPhone } from '../services/piiService.js';
import { buildAdminReportsFilter } from './adminReports.js';

export const adminStatsRouter = Router();
adminStatsRouter.use(requireAdminAuth);

adminStatsRouter.get(
  '/stats/overview',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (_req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const now = new Date();
      const d24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const d7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const d30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      const [
        activeReports,
        pendingReview,
        last24h,
        last7d,
        last30d,
        approvedCount,
        rejectedCount,
        reviewTimingAgg,
        responderTimingAgg,
      ] = await Promise.all([
        Incident.countDocuments({ status: { $in: ['active', 'responding'] } }),
        Incident.countDocuments({ reviewStatus: 'pending' }),
        Incident.countDocuments({ createdAt: { $gte: d24h } }),
        Incident.countDocuments({ createdAt: { $gte: d7d } }),
        Incident.countDocuments({ createdAt: { $gte: d30d } }),
        Incident.countDocuments({ reviewStatus: 'approved' }),
        Incident.countDocuments({ reviewStatus: 'rejected' }),
        Incident.aggregate([
          { $match: { reviewedAt: { $ne: null } } },
          {
            $project: {
              diffMs: { $subtract: ['$reviewedAt', '$createdAt'] },
            },
          },
          { $group: { _id: null, avgMs: { $avg: '$diffMs' } } },
        ]),
        Incident.aggregate([
          { $match: { 'responders.0': { $exists: true } } },
          {
            $project: {
              firstRespondedAt: { $arrayElemAt: ['$responders.respondedAt', 0] },
              createdAt: 1,
            },
          },
          {
            $project: {
              diffMs: { $subtract: ['$firstRespondedAt', '$createdAt'] },
            },
          },
          { $group: { _id: null, avgMs: { $avg: '$diffMs' } } },
        ]),
      ]);

      const reviewedTotal = approvedCount + rejectedCount;
      const verifiedPercent =
        reviewedTotal > 0 ? Number(((approvedCount / reviewedTotal) * 100).toFixed(1)) : 0;
      const rejectedPercent =
        reviewedTotal > 0 ? Number(((rejectedCount / reviewedTotal) * 100).toFixed(1)) : 0;

      res.json({
        activeReports,
        pendingReview,
        counts: { last24h, last7d, last30d },
        avgTimeToReviewMinutes: reviewTimingAgg[0]?.avgMs
          ? Number((reviewTimingAgg[0].avgMs / 60000).toFixed(1))
          : null,
        avgTimeToFirstResponderMinutes: responderTimingAgg[0]?.avgMs
          ? Number((responderTimingAgg[0].avgMs / 60000).toFixed(1))
          : null,
        reviewOutcome: {
          approvedCount,
          rejectedCount,
          verifiedPercent,
          rejectedPercent,
        },
      });
    } catch (err) {
      console.error('Admin overview stats error:', err);
      res.status(500).json({ error: 'Failed to load overview stats' });
    }
  }
);

adminStatsRouter.get(
  '/stats/timeseries',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const interval = req.query.interval === 'hour' ? 'hour' : 'day';
      const metric = String(req.query.metric || 'reports');
      const now = new Date();
      const from = req.query.from
        ? new Date(String(req.query.from))
        : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(String(req.query.to)) : now;

      const match: Record<string, unknown> = {
        createdAt: { $gte: from, $lte: to },
      };
      if (metric === 'accidents') match.type = 'accident';
      if (metric === 'potholes') match.type = 'pothole';
      if (metric === 'approved') match.reviewStatus = 'approved';

      const format = interval === 'hour' ? '%Y-%m-%dT%H:00' : '%Y-%m-%d';

      const series = await Incident.aggregate([
        { $match: match },
        {
          $group: {
            _id: { $dateToString: { format, date: '$createdAt' } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, bucket: '$_id', count: 1 } },
      ]);

      res.json({ metric, interval, from, to, series });
    } catch (err) {
      console.error('Admin timeseries error:', err);
      res.status(500).json({ error: 'Failed to load timeseries' });
    }
  }
);

adminStatsRouter.get(
  '/stats/severity-breakdown',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (_req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const breakdown = await Incident.aggregate([
        {
          $project: {
            effectiveSeverity: { $ifNull: ['$adminSeverity', '$severity'] },
            type: 1,
          },
        },
        {
          $group: {
            _id: { severity: '$effectiveSeverity', type: '$type' },
            count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            severity: '$_id.severity',
            type: '$_id.type',
            count: 1,
          },
        },
      ]);

      res.json({ breakdown });
    } catch (err) {
      console.error('Admin severity breakdown error:', err);
      res.status(500).json({ error: 'Failed to load severity breakdown' });
    }
  }
);

adminStatsRouter.get(
  '/stats/by-region',
  requireRole('analyst', 'moderator', 'superadmin'),
  async (_req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const regions = await Incident.aggregate([
        {
          $project: {
            region: {
              $ifNull: [
                '$address',
                {
                  $concat: [
                    { $toString: { $round: [{ $arrayElemAt: ['$location.coordinates', 1] }, 1] } },
                    ',',
                    { $toString: { $round: [{ $arrayElemAt: ['$location.coordinates', 0] }, 1] } },
                  ],
                },
              ],
            },
          },
        },
        { $group: { _id: '$region', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 50 },
        { $project: { _id: 0, region: '$_id', count: 1 } },
      ]);

      res.json({ regions });
    } catch (err) {
      console.error('Admin region stats error:', err);
      res.status(500).json({ error: 'Failed to load regional breakdown' });
    }
  }
);

function escapeCsv(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

adminStatsRouter.get(
  '/export/reports.csv',
  requireRole('moderator', 'superadmin'),
  async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const filter = buildAdminReportsFilter(req.query as Record<string, unknown>);
      const reports = await Incident.find(filter)
        .sort({ createdAt: -1 })
        .limit(5000)
        .populate('reporter', 'name phone');

      const header = [
        'id',
        'type',
        'reporterSeverity',
        'adminSeverity',
        'status',
        'reviewStatus',
        'priorityScore',
        'lng',
        'lat',
        'reporterName',
        'reporterPhone',
        'createdAt',
      ].join(',');

      const rows = reports.map((r) => {
        const rep =
          r.reporter && typeof r.reporter === 'object'
            ? (r.reporter as { name?: string; phone?: string })
            : {};
        const masked = maskPhone(rep.phone, req.admin!.role) ?? '';
        return [
          r.id,
          r.type,
          r.severity,
          r.adminSeverity ?? '',
          r.status,
          r.reviewStatus,
          r.priorityScore,
          r.location.coordinates[0],
          r.location.coordinates[1],
          rep.name ?? '',
          masked,
          r.createdAt.toISOString(),
        ]
          .map(escapeCsv)
          .join(',');
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="roadalert-reports.csv"');
      res.send([header, ...rows].join('\n'));
    } catch (err) {
      console.error('Admin CSV export error:', err);
      res.status(500).json({ error: 'Failed to export CSV' });
    }
  }
);

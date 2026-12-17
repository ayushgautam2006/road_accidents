import { Router, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { Incident, type IIncident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { buildNearSphereQuery } from '../services/geoService.js';
import { computePriorityScore } from '../services/priorityScoreService.js';
import { notifyNearbyUsers } from '../services/pushService.js';
import {
  emitIncidentCreated,
  emitIncidentResolved,
  emitIncidentResponderJoined,
} from '../services/socketService.js';
import {
  createIncidentSchema,
  nearbyQuerySchema,
  respondIncidentSchema,
} from '../validators/schemas.js';

export const incidentsRouter = Router();

/**
 * Pure helper for adding a responder to an incident document (testable without DB).
 */
export function applyResponderToIncident(
  incident: Pick<IIncident, 'status' | 'responders'>,
  responder: {
    userId: string;
    name: string;
    coordinates?: [number, number];
    etaMinutes?: number;
  }
): { added: boolean; alreadyResponding: boolean } {
  if (incident.status === 'resolved') {
    throw new Error('Cannot respond to a resolved incident');
  }

  const exists = incident.responders.some((r) => String(r.user) === responder.userId);
  if (exists) {
    return { added: false, alreadyResponding: true };
  }

  incident.responders.push({
    user: new mongoose.Types.ObjectId(responder.userId),
    name: responder.name,
    respondedAt: new Date(),
    etaMinutes: responder.etaMinutes,
    location: responder.coordinates
      ? { type: 'Point', coordinates: responder.coordinates }
      : undefined,
  });

  if (incident.status === 'active') {
    incident.status = 'responding';
  }

  return { added: true, alreadyResponding: false };
}

incidentsRouter.post(
  '/',
  requireAuth,
  validateBody(createIncidentSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { type, severity, description, coordinates, address } = req.body;
      const reporter = await User.findById(req.user!.userId).select('trustScore');
      const now = new Date();
      const priorityScore = computePriorityScore({
        severity,
        reporterTrustScore: reporter?.trustScore ?? 50,
        createdAt: now,
        now,
      });

      const incident = await Incident.create({
        type,
        severity,
        priorityScore,
        description,
        address,
        location: {
          type: 'Point',
          coordinates,
        },
        reporter: req.user!.userId,
      });

      const populated = await incident.populate('reporter', 'name');
      emitIncidentCreated(populated);

      // Fire-and-forget push notification dispatch to nearby subscribed users
      notifyNearbyUsers(
        {
          incidentId: incident.id,
          type: incident.type,
          severity: incident.severity,
          description: incident.description,
          coordinates,
        },
        req.user!.userId
      ).catch((err) => console.error('Push notification error:', err));

      res.status(201).json({ incident: populated });
    } catch (err) {
      console.error('Create incident error:', err);
      res.status(500).json({ error: 'Failed to create incident' });
    }
  }
);

incidentsRouter.get(
  '/nearby',
  validateQuery(nearbyQuerySchema),
  async (req: Request, res: Response) => {
    try {
      const { lng, lat, radiusKm, status } = (
        req as Request & { validatedQuery: { lng: number; lat: number; radiusKm: number; status: string } }
      ).validatedQuery;

      const filter: Record<string, unknown> = {
        location: buildNearSphereQuery([lng, lat], radiusKm),
        verifiedResolved: { $ne: true },
        reviewStatus: { $ne: 'rejected' },
      };

      if (status !== 'all') {
        filter.status = status;
      }

      const incidents = await Incident.find(filter)
        .limit(100)
        .populate('reporter', 'name');

      res.json({ incidents });
    } catch (err) {
      console.error('Nearby incidents error:', err);
      res.status(500).json({ error: 'Failed to fetch nearby incidents' });
    }
  }
);

incidentsRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      res.status(400).json({ error: 'Invalid incident ID' });
      return;
    }

    const incident = await Incident.findById(req.params.id).populate('reporter', 'name');
    if (!incident) {
      res.status(404).json({ error: 'Incident not found' });
      return;
    }

    res.json({ incident });
  } catch (err) {
    console.error('Get incident error:', err);
    res.status(500).json({ error: 'Failed to load incident' });
  }
});

incidentsRouter.post(
  '/:id/respond',
  requireAuth,
  validateBody(respondIncidentSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        res.status(400).json({ error: 'Invalid incident ID' });
        return;
      }

      const incident = await Incident.findById(req.params.id);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      if (incident.status === 'resolved') {
        res.status(400).json({ error: 'Incident is already resolved' });
        return;
      }

      const result = applyResponderToIncident(incident, {
        userId: req.user!.userId,
        name: req.user!.name,
        coordinates: req.body.coordinates,
        etaMinutes: req.body.etaMinutes,
      });

      if (result.added) {
        await incident.save();
        const populated = await incident.populate('reporter', 'name');
        emitIncidentResponderJoined(populated);
        res.json({ incident: populated, alreadyResponding: false });
        return;
      }

      const populated = await incident.populate('reporter', 'name');
      res.json({ incident: populated, alreadyResponding: true });
    } catch (err) {
      console.error('Respond incident error:', err);
      res.status(500).json({ error: 'Failed to respond to incident' });
    }
  }
);

incidentsRouter.patch(
  '/:id/resolve',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        res.status(400).json({ error: 'Invalid incident ID' });
        return;
      }

      const incident = await Incident.findById(req.params.id);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      incident.status = 'resolved';
      incident.resolvedAt = new Date();
      await incident.save();

      const populated = await incident.populate('reporter', 'name');
      emitIncidentResolved(populated);
      res.json({ incident: populated });
    } catch (err) {
      console.error('Resolve incident error:', err);
      res.status(500).json({ error: 'Failed to resolve incident' });
    }
  }
);

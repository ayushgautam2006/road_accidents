import { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { User } from '../models/User.js';
import {
  pushSubscriptionSchema,
  unsubscribePushSchema,
  updateAlertRadiusSchema,
  updateLocationSchema,
} from '../validators/schemas.js';

export const usersRouter = Router();

usersRouter.patch(
  '/location',
  requireAuth,
  validateBody(updateLocationSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { coordinates } = req.body;
      const user = await User.findByIdAndUpdate(
        req.user!.userId,
        {
          lastKnownLocation: {
            type: 'Point',
            coordinates,
          },
        },
        { new: true }
      ).select('-passwordHash');

      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      res.json({ lastKnownLocation: user.lastKnownLocation });
    } catch (err) {
      console.error('Update location error:', err);
      res.status(500).json({ error: 'Failed to update location' });
    }
  }
);

usersRouter.patch(
  '/alert-radius',
  requireAuth,
  validateBody(updateAlertRadiusSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { alertRadiusKm } = req.body;
      const user = await User.findByIdAndUpdate(
        req.user!.userId,
        { alertRadiusKm },
        { new: true }
      ).select('-passwordHash');

      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      res.json({ alertRadiusKm: user.alertRadiusKm });
    } catch (err) {
      console.error('Update alert radius error:', err);
      res.status(500).json({ error: 'Failed to update alert radius' });
    }
  }
);

usersRouter.post(
  '/push-subscribe',
  requireAuth,
  validateBody(pushSubscriptionSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const subscription = req.body;
      const user = await User.findById(req.user!.userId);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const existingIdx = user.pushSubscriptions.findIndex(
        (sub) => sub.endpoint === subscription.endpoint
      );
      if (existingIdx >= 0) {
        user.pushSubscriptions[existingIdx] = subscription;
      } else {
        user.pushSubscriptions.push(subscription);
      }
      await user.save();

      res.status(201).json({ subscribed: true, count: user.pushSubscriptions.length });
    } catch (err) {
      console.error('Push subscribe error:', err);
      res.status(500).json({ error: 'Failed to save push subscription' });
    }
  }
);

usersRouter.delete(
  '/push-subscribe',
  requireAuth,
  validateBody(unsubscribePushSchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { endpoint } = req.body;
      await User.findByIdAndUpdate(req.user!.userId, {
        $pull: { pushSubscriptions: { endpoint } },
      });
      res.json({ unsubscribed: true });
    } catch (err) {
      console.error('Push unsubscribe error:', err);
      res.status(500).json({ error: 'Failed to remove push subscription' });
    }
  }
);

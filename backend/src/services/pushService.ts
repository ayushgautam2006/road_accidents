import webpush, { type PushSubscription } from 'web-push';
import { getEnv } from '../config/env.js';
import { User, type PushSubscriptionRecord } from '../models/User.js';
import { buildGeoWithinQuery } from './geoService.js';
import { getSettings } from './settingsService.js';

export interface IncidentPushPayload {
  incidentId: string;
  type: 'accident' | 'pothole';
  severity: string;
  description: string;
  coordinates: [number, number];
}

export interface PushSender {
  sendNotification(subscription: PushSubscription, payload: string): Promise<unknown>;
}

let vapidConfigured = false;

export function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const env = getEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return false;
  }
  webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  vapidConfigured = true;
  return true;
}

export async function sendPushToSubscriptions(
  subscriptions: Array<{ userId: string; subscription: PushSubscriptionRecord }>,
  payload: IncidentPushPayload,
  sender: PushSender = webpush,
  removeExpiredEndpoint?: (userId: string, endpoint: string) => Promise<void>
): Promise<{ sent: number; failed: number; removed: number }> {
  const notificationBody = JSON.stringify({
    title:
      payload.type === 'accident'
        ? `RoadAlert: ${payload.severity.toUpperCase()} Accident Nearby`
        : `RoadAlert: Pothole Reported Nearby`,
    body: payload.description,
    url: `/?incident=${payload.incidentId}`,
    incidentId: payload.incidentId,
    coordinates: payload.coordinates,
  });

  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.all(
    subscriptions.map(async ({ userId, subscription }) => {
      try {
        await sender.sendNotification(subscription, notificationBody);
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 0;
        if ((statusCode === 404 || statusCode === 410) && removeExpiredEndpoint) {
          await removeExpiredEndpoint(userId, subscription.endpoint);
          removed += 1;
        }
      }
    })
  );

  return { sent, failed, removed };
}

export async function notifyNearbyUsers(
  payload: IncidentPushPayload,
  excludeUserId: string,
  searchRadiusKm?: number
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const resolvedRadiusKm = searchRadiusKm ?? (await getSettings()).notificationRadiusKm;

  const nearbyUsers = await User.find({
    _id: { $ne: excludeUserId },
    'pushSubscriptions.0': { $exists: true },
    lastKnownLocation: buildGeoWithinQuery(payload.coordinates, resolvedRadiusKm),
  }).select('_id pushSubscriptions');

  const targets: Array<{ userId: string; subscription: PushSubscriptionRecord }> = [];
  for (const user of nearbyUsers) {
    for (const sub of user.pushSubscriptions) {
      targets.push({ userId: user.id, subscription: sub });
    }
  }

  if (targets.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  return sendPushToSubscriptions(targets, payload, webpush, async (userId, endpoint) => {
    await User.findByIdAndUpdate(userId, {
      $pull: { pushSubscriptions: { endpoint } },
    });
  });
}

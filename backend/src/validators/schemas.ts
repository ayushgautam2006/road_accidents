import { z } from 'zod';

/**
 * GeoJSON Point coordinates are strictly [longitude, latitude].
 */
export const coordinatesSchema = z.tuple([
  z.number().finite().min(-180, 'Longitude must be >= -180').max(180, 'Longitude must be <= 180'),
  z.number().finite().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
]);

export const geoPointSchema = z.object({
  type: z.literal('Point').default('Point'),
  coordinates: coordinatesSchema,
});

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6).max(128),
  phone: z.string().trim().min(7).max(20).optional(),
  alertRadiusKm: z.number().min(0.5).max(50).optional().default(5),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

export const updateLocationSchema = z.object({
  coordinates: coordinatesSchema,
});

export const updateAlertRadiusSchema = z.object({
  alertRadiusKm: z.number().min(0.5).max(50),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export const unsubscribePushSchema = z.object({
  endpoint: z.string().url(),
});

export const createIncidentSchema = z.object({
  type: z.enum(['accident', 'pothole']),
  severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  description: z.string().trim().min(3).max(500),
  coordinates: coordinatesSchema,
  address: z.string().trim().max(200).optional(),
});

export const nearbyQuerySchema = z.object({
  lng: z.coerce.number().finite().min(-180).max(180),
  lat: z.coerce.number().finite().min(-90).max(90),
  radiusKm: z.coerce.number().min(0.1).max(100).default(10),
  status: z.enum(['active', 'responding', 'resolved', 'all']).default('all'),
});

export const respondIncidentSchema = z.object({
  coordinates: coordinatesSchema.optional(),
  etaMinutes: z.number().int().min(1).max(240).optional(),
});

export const hospitalsQuerySchema = z.object({
  lng: z.coerce.number().finite().min(-180).max(180),
  lat: z.coerce.number().finite().min(-90).max(90),
  radiusMeters: z.coerce.number().int().min(500).max(25000).default(5000),
});

export const routeQuerySchema = z.object({
  fromLng: z.coerce.number().finite().min(-180).max(180),
  fromLat: z.coerce.number().finite().min(-90).max(90),
  toLng: z.coerce.number().finite().min(-180).max(180),
  toLat: z.coerce.number().finite().min(-90).max(90),
});

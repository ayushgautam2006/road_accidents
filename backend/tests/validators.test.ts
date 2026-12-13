import { describe, expect, it } from 'vitest';
import {
  coordinatesSchema,
  createIncidentSchema,
  nearbyQuerySchema,
  registerSchema,
} from '../src/validators/schemas.js';

describe('Zod validation schemas', () => {
  it('accepts valid [longitude, latitude] coordinates', () => {
    const result = coordinatesSchema.safeParse([77.209, 28.6139]);
    expect(result.success).toBe(true);
  });

  it('rejects out-of-range longitude or latitude', () => {
    expect(coordinatesSchema.safeParse([181, 28.6]).success).toBe(false);
    expect(coordinatesSchema.safeParse([77.2, -91]).success).toBe(false);
  });

  it('validates createIncidentSchema with defaults', () => {
    const parsed = createIncidentSchema.parse({
      type: 'accident',
      description: 'Two-wheeler collision near Connaught Place',
      coordinates: [77.2167, 28.6315],
    });
    expect(parsed.severity).toBe('medium');
    expect(parsed.coordinates).toEqual([77.2167, 28.6315]);
  });

  it('coerces nearbyQuerySchema string params', () => {
    const parsed = nearbyQuerySchema.parse({
      lng: '72.8777',
      lat: '19.076',
      radiusKm: '15',
    });
    expect(parsed).toEqual({
      lng: 72.8777,
      lat: 19.076,
      radiusKm: 15,
      status: 'all',
    });
  });

  it('rejects short password in registerSchema', () => {
    const res = registerSchema.safeParse({
      name: 'Aarav',
      email: 'aarav@example.com',
      password: '123',
    });
    expect(res.success).toBe(false);
  });
});

import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { applyResponderToIncident } from '../src/routes/incidents.js';
import {
  buildGeoWithinQuery,
  buildNearSphereQuery,
  EARTH_RADIUS_KM,
  haversineDistanceKm,
} from '../src/services/geoService.js';

describe('GeoService & Incident responder logic', () => {
  it('builds a $nearSphere query with [lng, lat] and meters', () => {
    const query = buildNearSphereQuery([77.209, 28.6139], 5);
    expect(query).toEqual({
      $nearSphere: {
        $geometry: {
          type: 'Point',
          coordinates: [77.209, 28.6139],
        },
        $maxDistance: 5000,
      },
    });
  });

  it('builds a $geoWithin $centerSphere query in radians', () => {
    const query = buildGeoWithinQuery([72.8777, 19.076], 10);
    expect(query).toEqual({
      $geoWithin: {
        $centerSphere: [[72.8777, 19.076], 10 / EARTH_RADIUS_KM],
      },
    });
  });

  it('calculates reasonable haversine distance between Delhi and Noida', () => {
    const dist = haversineDistanceKm([77.209, 28.6139], [77.391, 28.5355]);
    expect(dist).toBeGreaterThan(15);
    expect(dist).toBeLessThan(25);
  });

  it('transitions active incident to responding and prevents duplicate responders', () => {
    const incident = {
      status: 'active' as const,
      responders: [] as Array<{
        user: mongoose.Types.ObjectId;
        name: string;
        respondedAt: Date;
      }>,
    };
    const userId = new mongoose.Types.ObjectId().toString();

    const first = applyResponderToIncident(incident, {
      userId,
      name: 'Priya',
      coordinates: [77.21, 28.62],
      etaMinutes: 6,
    });
    expect(first).toEqual({ added: true, alreadyResponding: false });
    expect(incident.status).toBe('responding');
    expect(incident.responders).toHaveLength(1);

    const second = applyResponderToIncident(incident, { userId, name: 'Priya' });
    expect(second).toEqual({ added: false, alreadyResponding: true });
    expect(incident.responders).toHaveLength(1);
  });

  it('throws when responding to a resolved incident', () => {
    const incident = { status: 'resolved' as const, responders: [] };
    expect(() =>
      applyResponderToIncident(incident, {
        userId: new mongoose.Types.ObjectId().toString(),
        name: 'Vikram',
      })
    ).toThrow('Cannot respond to a resolved incident');
  });
});

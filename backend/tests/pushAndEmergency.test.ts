import { describe, expect, it, vi } from 'vitest';
import { getDrivingRoute, parseOsrmRoute } from '../src/services/osrmService.js';
import {
  findNearbyHospitals,
  findNearbyPoliceStations,
  parseOverpassHospitals,
} from '../src/services/overpassService.js';
import { sendPushToSubscriptions } from '../src/services/pushService.js';

describe('Push, Overpass, and OSRM services', () => {
  it('sends push notifications and removes expired 410 subscriptions', async () => {
    const removeExpired = vi.fn().mockResolvedValue(undefined);
    const mockSender = {
      sendNotification: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce({ statusCode: 410 }),
    };

    const result = await sendPushToSubscriptions(
      [
        {
          userId: 'u1',
          subscription: {
            endpoint: 'https://push.example.com/ok',
            keys: { p256dh: 'k1', auth: 'a1' },
          },
        },
        {
          userId: 'u2',
          subscription: {
            endpoint: 'https://push.example.com/expired',
            keys: { p256dh: 'k2', auth: 'a2' },
          },
        },
      ],
      {
        incidentId: 'inc-1',
        type: 'accident',
        severity: 'high',
        description: 'Highway pileup',
        coordinates: [77.209, 28.6139],
      },
      mockSender,
      removeExpired
    );

    expect(result).toEqual({ sent: 1, failed: 1, removed: 1 });
    expect(removeExpired).toHaveBeenCalledWith('u2', 'https://push.example.com/expired');
  });

  it('parses Overpass hospital nodes and ways sorted by distance', () => {
    const hospitals = parseOverpassHospitals(
      {
        elements: [
          {
            id: 101,
            type: 'way',
            center: { lat: 28.63, lon: 77.22 },
            tags: { name: 'City Care Hospital', amenity: 'hospital', phone: '+91-11-123456' },
          },
          {
            id: 102,
            type: 'node',
            lat: 28.614,
            lon: 77.21,
            tags: { name: 'AIIMS Trauma Center', amenity: 'hospital' },
          },
        ],
      },
      [77.209, 28.6139]
    );

    expect(hospitals).toHaveLength(2);
    expect(hospitals[0].name).toBe('AIIMS Trauma Center');
    expect(hospitals[0].coordinates).toEqual([77.21, 28.614]);
    expect(hospitals[0].distanceKm).toBeLessThan(hospitals[1].distanceKm);
  });

  it('parses OSRM route and calls configured base URL', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 2450.4,
            duration: 312.8,
            geometry: {
              type: 'LineString',
              coordinates: [
                [77.209, 28.6139],
                [77.22, 28.62],
              ],
            },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const route = await getDrivingRoute(
      [77.209, 28.6139],
      [77.22, 28.62],
      mockFetch,
      'https://osrm.custom.local'
    );

    expect(route.distanceMeters).toBe(2450);
    expect(route.durationSeconds).toBe(313);
    expect(route.geometry.coordinates).toHaveLength(2);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://osrm.custom.local/route/v1/driving/77.209,28.6139;77.22,28.62?overview=full&geometries=geojson',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('throws on empty OSRM routes', () => {
    expect(() => parseOsrmRoute({ code: 'NoRoute', routes: [] })).toThrow(
      'No route found from OSRM'
    );
  });

  it('returns no hospitals instead of distant static fallbacks when Overpass is unavailable', async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;
    const hospitals = await findNearbyHospitals(77.209, 28.6139, 5000, failingFetch);
    expect(hospitals).toEqual([]);
  });

  it('does not mix distant fallback hospitals into live Overpass results', async () => {
    const liveFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        elements: [
          {
            id: 301,
            type: 'node',
            lat: 28.615,
            lon: 77.211,
            tags: { name: 'Nearby Live Hospital', amenity: 'hospital' },
          },
          {
            id: 302,
            type: 'node',
            lat: 28.62,
            lon: 77.218,
            tags: { name: 'Second Live Hospital', amenity: 'hospital' },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const hospitals = await findNearbyHospitals(77.209, 28.6139, 5000, liveFetch);
    expect(hospitals).toHaveLength(2);
    expect(hospitals.every((hospital) => !hospital.isFallback)).toBe(true);
  });

  it('returns nearby police stations from Overpass and no static fallbacks when unavailable', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        elements: [
          {
            id: 201,
            type: 'node',
            lat: 28.615,
            lon: 77.211,
            tags: { name: 'Connaught Place Police Station', amenity: 'police', phone: '100' },
          },
          {
            id: 202,
            type: 'way',
            center: { lat: 28.625, lon: 77.22 },
            tags: { name: 'Parliament Street PS', amenity: 'police' },
          },
          {
            id: 203,
            type: 'node',
            lat: 28.63,
            lon: 77.225,
            tags: { name: 'Barakhamba PS', amenity: 'police' },
          },
        ],
      }),
    }) as unknown as typeof fetch;

    const stations = await findNearbyPoliceStations(77.209, 28.6139, 5000, mockFetch);
    expect(stations).toHaveLength(3);
    expect(stations[0].name).toBe('Connaught Place Police Station');

    const failingFetch = vi.fn().mockRejectedValue(new Error('Timeout')) as unknown as typeof fetch;
    const fallbackStations = await findNearbyPoliceStations(77.209, 28.6139, 5000, failingFetch);
    expect(fallbackStations).toEqual([]);
  });
});

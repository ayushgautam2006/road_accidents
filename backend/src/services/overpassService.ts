import { getEnv } from '../config/env.js';
import { haversineDistanceKm } from './geoService.js';

export interface HospitalResult {
  id: string;
  name: string;
  amenity: string;
  phone?: string;
  address?: string;
  coordinates: [number, number]; // [longitude, latitude]
  distanceKm: number;
}

interface OverpassElement {
  id: number;
  type: 'node' | 'way' | 'relation';
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

export function buildOverpassHospitalQuery(
  lng: number,
  lat: number,
  radiusMeters: number
): string {
  return `[out:json][timeout:15];
(
  node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
  way["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
  node["amenity"="clinic"](around:${radiusMeters},${lat},${lng});
);
out center 20;`;
}

export function parseOverpassHospitals(
  data: OverpassResponse,
  origin: [number, number]
): HospitalResult[] {
  const elements = data.elements ?? [];
  const results: HospitalResult[] = [];

  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;

    const tags = el.tags ?? {};
    const coordinates: [number, number] = [lon, lat];
    const addressParts = [tags['addr:street'], tags['addr:city']].filter(Boolean);

    results.push({
      id: `${el.type}-${el.id}`,
      name: tags.name || (tags.amenity === 'clinic' ? 'Medical Clinic' : 'Hospital'),
      amenity: tags.amenity || 'hospital',
      phone: tags.phone || tags['contact:phone'],
      address: addressParts.length > 0 ? addressParts.join(', ') : tags['addr:full'],
      coordinates,
      distanceKm: Number(haversineDistanceKm(origin, coordinates).toFixed(2)),
    });
  }

  return results.sort((a, b) => a.distanceKm - b.distanceKm);
}

export async function findNearbyHospitals(
  lng: number,
  lat: number,
  radiusMeters = 5000,
  fetchFn: typeof fetch = fetch,
  overpassUrl?: string
): Promise<HospitalResult[]> {
  const url = overpassUrl ?? getEnv().OVERPASS_API_URL;
  const query = buildOverpassHospitalQuery(lng, lat, radiusMeters);

  const response = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Overpass API returned ${response.status}`);
  }

  const json = (await response.json()) as OverpassResponse;
  return parseOverpassHospitals(json, [lng, lat]);
}

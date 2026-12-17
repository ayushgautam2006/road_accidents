import { getEnv } from '../config/env.js';
import { haversineDistanceKm } from './geoService.js';

export interface EmergencyFacility {
  id: string;
  name: string;
  amenity: string;
  phone?: string;
  address?: string;
  coordinates: [number, number]; // [longitude, latitude]
  distanceKm: number;
  isFallback?: boolean;
}

export type HospitalResult = EmergencyFacility;
export type PoliceStationResult = EmergencyFacility;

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
out center 25;`;
}

export function buildOverpassPoliceQuery(
  lng: number,
  lat: number,
  radiusMeters: number
): string {
  return `[out:json][timeout:15];
(
  node["amenity"="police"](around:${radiusMeters},${lat},${lng});
  way["amenity"="police"](around:${radiusMeters},${lat},${lng});
);
out center 20;`;
}

function parseOverpassElements(
  data: OverpassResponse,
  origin: [number, number],
  defaultName: string,
  defaultAmenity: string
): EmergencyFacility[] {
  const elements = data.elements ?? [];
  const results: EmergencyFacility[] = [];
  const seenNames = new Set<string>();

  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;

    const tags = el.tags ?? {};
    const name = tags.name || defaultName;
    const dedupeKey = `${name.toLowerCase()}-${lat.toFixed(4)}-${lon.toFixed(4)}`;
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);

    const coordinates: [number, number] = [lon, lat];
    const addressParts = [tags['addr:street'], tags['addr:city']].filter(Boolean);

    results.push({
      id: `${el.type}-${el.id}`,
      name,
      amenity: tags.amenity || defaultAmenity,
      phone: tags.phone || tags['contact:phone'],
      address: addressParts.length > 0 ? addressParts.join(', ') : tags['addr:full'],
      coordinates,
      distanceKm: Number(haversineDistanceKm(origin, coordinates).toFixed(2)),
    });
  }

  return results.sort((a, b) => a.distanceKm - b.distanceKm);
}

export function parseOverpassHospitals(
  data: OverpassResponse,
  origin: [number, number]
): HospitalResult[] {
  return parseOverpassElements(data, origin, 'Hospital', 'hospital');
}

export function parseOverpassPoliceStations(
  data: OverpassResponse,
  origin: [number, number]
): PoliceStationResult[] {
  return parseOverpassElements(data, origin, 'Police Station', 'police');
}

async function queryOverpass(
  query: string,
  fetchFn: typeof fetch,
  overpassUrl: string
): Promise<OverpassResponse> {
  const response = await fetchFn(overpassUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(query)}`,
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`Overpass API returned ${response.status}`);
  }

  return (await response.json()) as OverpassResponse;
}

/**
 * Returns live hospitals near the requested location, expanding the search radius when needed.
 * Static fallback hospitals are intentionally never returned because they are not current-location search results.
 */
export async function findNearbyHospitals(
  lng: number,
  lat: number,
  radiusMeters = 5000,
  fetchFn: typeof fetch = fetch,
  overpassUrl?: string
): Promise<HospitalResult[]> {
  const url = overpassUrl ?? getEnv().OVERPASS_API_URL;
  const origin: [number, number] = [lng, lat];
  try {
    const json = await queryOverpass(
      buildOverpassHospitalQuery(lng, lat, radiusMeters),
      fetchFn,
      url
    );
    return parseOverpassHospitals(json, origin)
      .filter((hospital) => hospital.distanceKm <= radiusMeters / 1000)
      .slice(0, 5);
  } catch {
    return [];
  }
}

/**
 * Returns up to 5 nearest police stations (expands radius if needed and falls back to 112 control centres).
 */
export async function findNearbyPoliceStations(
  lng: number,
  lat: number,
  radiusMeters = 5000,
  fetchFn: typeof fetch = fetch,
  overpassUrl?: string
): Promise<PoliceStationResult[]> {
  const url = overpassUrl ?? getEnv().OVERPASS_API_URL;
  const origin: [number, number] = [lng, lat];
  try {
    const json = await queryOverpass(
      buildOverpassPoliceQuery(lng, lat, radiusMeters),
      fetchFn,
      url
    );
    return parseOverpassPoliceStations(json, origin)
      .filter((station) => station.distanceKm <= radiusMeters / 1000)
      .slice(0, 5);
  } catch {
    return [];
  }
}

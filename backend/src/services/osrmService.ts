import { getEnv } from '../config/env.js';

export interface RouteResult {
  distanceMeters: number;
  durationSeconds: number;
  geometry: {
    type: 'LineString';
    coordinates: Array<[number, number]>; // [longitude, latitude]
  };
}

interface OsrmApiResponse {
  code?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: {
      type: 'LineString';
      coordinates: Array<[number, number]>;
    };
  }>;
}

export function parseOsrmRoute(data: OsrmApiResponse): RouteResult {
  if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
    throw new Error('No route found from OSRM');
  }

  const route = data.routes[0];
  return {
    distanceMeters: Math.round(route.distance),
    durationSeconds: Math.round(route.duration),
    geometry: route.geometry,
  };
}

export async function getDrivingRoute(
  from: [number, number],
  to: [number, number],
  fetchFn: typeof fetch = fetch,
  osrmBaseUrl?: string
): Promise<RouteResult> {
  const baseUrl = (osrmBaseUrl ?? getEnv().OSRM_BASE_URL).replace(/\/$/, '');
  const [fromLng, fromLat] = from;
  const [toLng, toLat] = to;
  const url = `${baseUrl}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;

  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`OSRM API returned ${response.status}`);
  }

  const json = (await response.json()) as OsrmApiResponse;
  return parseOsrmRoute(json);
}

import type {
  GeoCoordinates,
  Hospital,
  Incident,
  IncidentSeverity,
  IncidentType,
  PoliceStation,
  RouteResult,
  UserProfile,
} from './types';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function registerUser(body: {
  name: string;
  email: string;
  password: string;
  phone?: string;
}): Promise<{ token: string; user: UserProfile }> {
  return request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function loginUser(body: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function fetchMe(token: string): Promise<{ user: UserProfile }> {
  return request('/api/auth/me', {}, token);
}

export async function updateUserLocation(
  coordinates: GeoCoordinates,
  token: string
): Promise<void> {
  await request(
    '/api/users/location',
    {
      method: 'PATCH',
      body: JSON.stringify({ coordinates }),
    },
    token
  );
}

export async function savePushSubscription(
  subscription: PushSubscriptionJSON,
  token: string
): Promise<void> {
  await request(
    '/api/users/push-subscribe',
    {
      method: 'POST',
      body: JSON.stringify(subscription),
    },
    token
  );
}

export async function fetchNearbyIncidents(
  [lng, lat]: GeoCoordinates,
  radiusKm = 15
): Promise<Incident[]> {
  const data = await request<{ incidents: Incident[] }>(
    `/api/incidents/nearby?lng=${lng}&lat=${lat}&radiusKm=${radiusKm}`
  );
  return data.incidents;
}

export async function createIncident(
  body: {
    type: IncidentType;
    severity: IncidentSeverity;
    description: string;
    coordinates: GeoCoordinates;
    address?: string;
  },
  token: string
): Promise<Incident> {
  const data = await request<{ incident: Incident }>(
    '/api/incidents',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    token
  );
  return data.incident;
}

export async function respondToIncident(
  incidentId: string,
  coordinates: GeoCoordinates | undefined,
  token: string
): Promise<{ incident: Incident; alreadyResponding: boolean }> {
  return request(
    `/api/incidents/${incidentId}/respond`,
    {
      method: 'POST',
      body: JSON.stringify(coordinates ? { coordinates } : {}),
    },
    token
  );
}

export async function resolveIncident(incidentId: string, token: string): Promise<Incident> {
  const data = await request<{ incident: Incident }>(
    `/api/incidents/${incidentId}/resolve`,
    { method: 'PATCH' },
    token
  );
  return data.incident;
}

export async function fetchNearbyHospitals(
  [lng, lat]: GeoCoordinates,
  radiusMeters = 5000
): Promise<Hospital[]> {
  const data = await request<{ hospitals: Hospital[] }>(
    `/api/emergency/hospitals?lng=${lng}&lat=${lat}&radiusMeters=${radiusMeters}`
  );
  return data.hospitals;
}

export async function fetchNearbyPoliceStations(
  [lng, lat]: GeoCoordinates,
  radiusMeters = 5000
): Promise<PoliceStation[]> {
  const data = await request<{ policeStations: PoliceStation[] }>(
    `/api/emergency/police?lng=${lng}&lat=${lat}&radiusMeters=${radiusMeters}`
  );
  return data.policeStations;
}

export async function fetchDrivingRoute(
  from: GeoCoordinates,
  to: GeoCoordinates
): Promise<RouteResult> {
  const [fromLng, fromLat] = from;
  const [toLng, toLat] = to;
  const data = await request<{ route: RouteResult }>(
    `/api/emergency/route?fromLng=${fromLng}&fromLat=${fromLat}&toLng=${toLng}&toLat=${toLat}`
  );
  return data.route;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

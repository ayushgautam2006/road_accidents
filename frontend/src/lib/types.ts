/**
 * Backend / GeoJSON Point coordinates are strictly [longitude, latitude].
 */
export type GeoCoordinates = [number, number];

/**
 * Leaflet expects [latitude, longitude].
 */
export type LeafletLatLng = [number, number];

export function toLeafletLatLng([lng, lat]: GeoCoordinates): LeafletLatLng {
  return [lat, lng];
}

export function toGeoJsonCoordinates([lat, lng]: LeafletLatLng): GeoCoordinates {
  return [lng, lat];
}

export type IncidentType = 'accident' | 'pothole';
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'active' | 'responding' | 'resolved';

export interface Responder {
  user: string;
  name: string;
  respondedAt: string;
  etaMinutes?: number;
}

export interface Incident {
  _id: string;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  description: string;
  address?: string;
  location: {
    type: 'Point';
    coordinates: GeoCoordinates;
  };
  reporter?: { _id: string; name: string } | string;
  responders: Responder[];
  createdAt: string;
  updatedAt: string;
}

export interface Hospital {
  id: string;
  name: string;
  amenity: string;
  phone?: string;
  address?: string;
  coordinates: GeoCoordinates;
  distanceKm: number;
  isFallback?: boolean;
}

export type PoliceStation = Hospital;

export interface RouteResult {
  distanceMeters: number;
  durationSeconds: number;
  geometry: {
    type: 'LineString';
    coordinates: GeoCoordinates[];
  };
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  alertRadiusKm: number;
}

export const EARTH_RADIUS_KM = 6378.1;

/**
 * Builds a MongoDB $nearSphere filter for [longitude, latitude] coordinates.
 */
export function buildNearSphereQuery(
  coordinates: [number, number],
  maxDistanceKm: number
): Record<string, unknown> {
  return {
    $nearSphere: {
      $geometry: {
        type: 'Point',
        coordinates,
      },
      $maxDistance: Math.round(maxDistanceKm * 1000),
    },
  };
}

/**
 * Builds a MongoDB $geoWithin / $centerSphere filter for [longitude, latitude] coordinates.
 */
export function buildGeoWithinQuery(
  coordinates: [number, number],
  radiusKm: number
): Record<string, unknown> {
  return {
    $geoWithin: {
      $centerSphere: [coordinates, radiusKm / EARTH_RADIUS_KM],
    },
  };
}

/**
 * Haversine distance in kilometers between two [longitude, latitude] points.
 */
export function haversineDistanceKm(
  from: [number, number],
  to: [number, number]
): number {
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

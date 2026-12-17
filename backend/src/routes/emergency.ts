import { Router, type Request, type Response } from 'express';
import { validateQuery } from '../middleware/validate.js';
import { getDrivingRoute } from '../services/osrmService.js';
import {
  findNearbyHospitals,
  findNearbyPoliceStations,
} from '../services/overpassService.js';
import { hospitalsQuerySchema, routeQuerySchema } from '../validators/schemas.js';

export const emergencyRouter = Router();

emergencyRouter.get(
  '/hospitals',
  validateQuery(hospitalsQuerySchema),
  async (req: Request, res: Response) => {
    try {
      const { lng, lat, radiusMeters } = (
        req as Request & {
          validatedQuery: { lng: number; lat: number; radiusMeters: number };
        }
      ).validatedQuery;

      const hospitals = await findNearbyHospitals(lng, lat, radiusMeters);
      res.json({ hospitals });
    } catch (err) {
      console.error('Overpass hospitals error:', err);
      res.status(502).json({ error: 'Failed to fetch nearby hospitals from Overpass API' });
    }
  }
);

emergencyRouter.get(
  '/police',
  validateQuery(hospitalsQuerySchema),
  async (req: Request, res: Response) => {
    try {
      const { lng, lat, radiusMeters } = (
        req as Request & {
          validatedQuery: { lng: number; lat: number; radiusMeters: number };
        }
      ).validatedQuery;

      const policeStations = await findNearbyPoliceStations(lng, lat, radiusMeters);
      res.json({ policeStations });
    } catch (err) {
      console.error('Overpass police stations error:', err);
      res.status(502).json({ error: 'Failed to fetch nearby police stations' });
    }
  }
);

emergencyRouter.get(
  '/route',
  validateQuery(routeQuerySchema),
  async (req: Request, res: Response) => {
    try {
      const { fromLng, fromLat, toLng, toLat } = (
        req as Request & {
          validatedQuery: {
            fromLng: number;
            fromLat: number;
            toLng: number;
            toLat: number;
          };
        }
      ).validatedQuery;

      const route = await getDrivingRoute([fromLng, fromLat], [toLng, toLat]);
      res.json({ route });
    } catch (err) {
      console.error('OSRM route error:', err);
      res.status(502).json({ error: 'Failed to calculate route from OSRM' });
    }
  }
);

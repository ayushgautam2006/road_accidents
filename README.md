# RoadAlert

Crowdsourced road accident & pothole reporting and emergency response web app for India.

## Architecture

- **`/backend`** — Node.js, Express, TypeScript, Mongoose (`2dsphere` geospatial indexes), Zod validation, JWT authentication, Socket.IO real-time updates, Web Push (`web-push` with VAPID), Overpass hospital lookup, OSRM routing, and Vitest unit tests.
- **`/frontend`** — Next.js (App Router), TypeScript, Tailwind CSS, React-Leaflet (OpenStreetMap tiles), Socket.IO client, and installable PWA (`public/manifest.json` + `public/sw.js`).
- **`docker-compose.yml`** — Local MongoDB 7 instance with persistent storage.

> **Coordinate Convention**: All GeoJSON `Point` objects, Mongoose schemas, and backend API payloads strictly use `[longitude, latitude]`. The frontend converts between `[lng, lat]` and Leaflet `[lat, lng]` via `toLeafletLatLng` and `toGeoJsonCoordinates` in `frontend/src/lib/types.ts`.

---

## Local Setup

### 1. Start MongoDB
```bash
docker compose up -d
```

### 2. Generate VAPID Keys (Web Push)
```bash
npx web-push generate-vapid-keys
```

### 3. Configure Environment Variables
- Copy `backend/.env.example` to `backend/.env` and set `JWT_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `MONGODB_URI`.
- Copy `frontend/.env.example` to `frontend/.env.local` and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (matching the backend public VAPID key).

### 4. Seed Initial Superadmin (Optional)
```bash
cd backend
npm run seed:admin
```

### 5. Run Backend & Frontend
```bash
# Terminal 1: Backend (http://localhost:4000)
cd backend
npm install
npm run dev

# Terminal 2: Frontend (http://localhost:3000)
cd frontend
npm install
npm run dev
```

---

## API Endpoints

### Health
- `GET /api/health` — Service health check

### Auth & Users
- `POST /api/auth/register` — Register user (`name`, `email`, `password`, optional `phone`, `alertRadiusKm`)
- `POST /api/auth/login` — Login and receive JWT
- `GET /api/auth/me` — Get current user profile (Bearer token)
- `PATCH /api/users/location` — Update user's `lastKnownLocation` (`[lng, lat]`)
- `PATCH /api/users/alert-radius` — Update alert radius in km (`0.5`–`50`)
- `POST /api/users/push-subscribe` — Save Web Push subscription
- `DELETE /api/users/push-subscribe` — Remove Web Push subscription

### Incidents & Real-Time
- `POST /api/incidents` — Report an `accident` or `pothole`, trigger Web Push to nearby users (`$geoWithin`), and broadcast via Socket.IO (`incident:created`)
- `GET /api/incidents/nearby?lng=&lat=&radiusKm=&status=` — Query nearby incidents using `$nearSphere`
- `GET /api/incidents/:id` — Get incident details
- `POST /api/incidents/:id/respond` — Respond `"I can help"` (broadcasts `incident:responder_joined`)
- `PATCH /api/incidents/:id/resolve` — Mark incident resolved (broadcasts `incident:resolved`)

### Emergency Services
- `GET /api/emergency/hospitals?lng=&lat=&radiusMeters=` — Nearest hospitals/clinics via Overpass API
- `GET /api/emergency/route?fromLng=&fromLat=&toLng=&toLat=` — Driving route & ETA via OSRM API

### Admin Backend (Isolated JWT + RBAC: `analyst` | `moderator` | `superadmin`)
- `POST /api/admin/auth/login` — Admin login (IP rate-limited, 15m lockout after 5 failures, optional `totpCode`, sets `httpOnly` refresh cookie)
- `POST /api/admin/auth/refresh` — Refresh short-lived admin access token
- `POST /api/admin/auth/logout` — Clear refresh cookie
- `POST /api/admin/auth/totp/setup` & `/totp/enable` — Superadmin TOTP 2FA setup & activation (`otplib`)
- `GET /api/admin/reports` — Filterable, searchable, priority-sorted report queue with cursor pagination (`analyst`+)
- `GET /api/admin/reports/:id` — Full report picture, reporter trust summary, nearby similar reports (<200m), audit history (`analyst`+)
- `PATCH /api/admin/reports/:id/review` — Review & override `adminSeverity` without mutating original `severity` (`moderator`+)
- `POST /api/admin/reports/bulk` — Bulk approve/reject/flag up to 100 reports (`moderator`+)
- `POST /api/admin/reports/:id/merge` — Merge duplicate report into `targetId` (`moderator`+)
- `GET /api/admin/users`, `GET /api/admin/users/:id` — User list/details with masked phone PII for non-superadmins (`analyst`+)
- `PATCH /api/admin/users/:id` — Ban/unban with reason & adjust `trustScore` (`moderator`+)
- `GET /api/admin/audit-logs` — Append-only audit log query (`superadmin` only)
- `GET /api/admin/stats/overview`, `/timeseries`, `/severity-breakdown`, `/by-region` — Analytics (`analyst`+)
- `GET /api/admin/export/reports.csv` — CSV export with PII masking (`moderator`+)
- `GET/PATCH /api/admin/settings` — Cached system settings (`superadmin` only)
- `GET/POST/PATCH /api/admin/accounts` — Admin account management (`superadmin` only)
- Socket.IO `/admin` namespace (JWT-authenticated) emits `report:new`, `report:reviewed`, and `user:banned`.

See [backend/requests.http](backend/requests.http) for ready-to-run HTTP examples.

---

## Testing & Verification

```bash
# Backend typecheck & Vitest suite
cd backend
npm run typecheck
npm test

# Frontend typecheck & production build
cd frontend
npm run typecheck
npm run build
```

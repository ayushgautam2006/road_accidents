'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Cross,
  HandHelping,
  LogIn,
  LogOut,
  MapPin,
  Navigation,
  PhoneCall,
  ShieldAlert,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { AuthModal } from '@/components/AuthModal';
import { ReportModal } from '@/components/ReportModal';
import {
  createIncident,
  fetchDrivingRoute,
  fetchMe,
  fetchNearbyHospitals,
  fetchNearbyIncidents,
  fetchNearbyPoliceStations,
  resolveIncident,
  respondToIncident,
  savePushSubscription,
  updateUserLocation,
  urlBase64ToUint8Array,
} from '@/lib/api';
import type {
  GeoCoordinates,
  Hospital,
  Incident,
  PoliceStation,
  RouteResult,
  UserProfile,
} from '@/lib/types';

const RoadMap = dynamic(() => import('@/components/RoadMap'), { ssr: false });

// Default center: New Delhi [longitude, latitude]
const DEFAULT_CENTER: GeoCoordinates = [77.209, 28.6139];
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';

export default function HomePage() {
  const [center, setCenter] = useState<GeoCoordinates>(DEFAULT_CENTER);
  const [userLocation, setUserLocation] = useState<GeoCoordinates | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [policeStations, setPoliceStations] = useState<PoliceStation[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [activeRoute, setActiveRoute] = useState<RouteResult | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);

  const [authOpen, setAuthOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [pickMode, setPickMode] = useState(false);
  const [reportCoords, setReportCoords] = useState<GeoCoordinates>(DEFAULT_CENTER);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadNearbyData = useCallback(async (coords: GeoCoordinates) => {
    try {
      const [incList, hospList, policeList] = await Promise.all([
        fetchNearbyIncidents(coords, 15).catch(() => [] as Incident[]),
        fetchNearbyHospitals(coords, 5000).catch(() => [] as Hospital[]),
        fetchNearbyPoliceStations(coords, 5000).catch(() => [] as PoliceStation[]),
      ]);
      setIncidents(incList);
      setHospitals(hospList.slice(0, 5));
      setPoliceStations(policeList.slice(0, 5));
    } catch (err) {
      console.error('Failed to load nearby data:', err);
    }
  }, []);

  const locateUser = useCallback(() => {
    if (!navigator.geolocation) {
      setStatusMessage('Location services are not supported by this browser.');
      setIncidents([]);
      setHospitals([]);
      setPoliceStations([]);
      return;
    }

    setStatusMessage('Locating you for the nearest hospitals...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: GeoCoordinates = [pos.coords.longitude, pos.coords.latitude];
        setUserLocation(coords);
        setCenter(coords);
        setReportCoords(coords);
        setStatusMessage('Using your current location.');
        loadNearbyData(coords);
      },
      () => {
        setStatusMessage('Location access unavailable. Allow location to find facilities near you.');
        setIncidents([]);
        setHospitals([]);
        setPoliceStations([]);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }, [loadNearbyData]);

  // Load saved token & register service worker
  useEffect(() => {
    const saved = window.localStorage.getItem('roadalert_token');
    if (saved) {
      setToken(saved);
      fetchMe(saved)
        .then((res) => setUser(res.user))
        .catch(() => {
          window.localStorage.removeItem('roadalert_token');
          setToken(null);
        });
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    }
  }, []);

  // Get user geolocation
  useEffect(() => {
    locateUser();
  }, [locateUser]);

  // Sync user location to backend when authenticated
  useEffect(() => {
    if (token && userLocation) {
      updateUserLocation(userLocation, token).catch(() => { });
    }
  }, [token, userLocation]);

  // Real-time Socket.IO updates
  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });

    const upsertIncident = (incoming: Incident) => {
      setIncidents((prev) => {
        const idx = prev.findIndex((i) => i._id === incoming._id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = incoming;
          return copy;
        }
        return [incoming, ...prev];
      });
      setSelectedIncident((prev) => (prev?._id === incoming._id ? incoming : prev));
    };

    socket.on('incident:created', upsertIncident);
    socket.on('incident:responder_joined', upsertIncident);
    socket.on('incident:resolved', upsertIncident);
    socket.on('incident:removed', ({ id }: { id: string }) => {
      setIncidents((prev) => prev.filter((i) => i._id !== id));
      setSelectedIncident((prev) => (prev?._id === id ? null : prev));
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  async function handleEnablePush() {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    if (!VAPID_PUBLIC_KEY) {
      setStatusMessage('Push notifications require NEXT_PUBLIC_VAPID_PUBLIC_KEY.');
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setStatusMessage('Web Push is not supported in this browser.');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMessage('Notification permission denied.');
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      });

      await savePushSubscription(subscription.toJSON(), token);
      setPushEnabled(true);
      setStatusMessage('Nearby emergency alerts enabled!');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to enable push');
    }
  }

  async function handleRespond(incident: Incident) {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    try {
      const res = await respondToIncident(incident._id, userLocation ?? undefined, token);
      setSelectedIncident(res.incident);
      setStatusMessage(
        res.alreadyResponding
          ? 'You are already listed as a responder.'
          : 'Thank you! Marked as responding.'
      );
      if (userLocation) {
        const route = await fetchDrivingRoute(userLocation, incident.location.coordinates);
        setActiveRoute(route);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not respond');
    }
  }

  async function handleResolve(incident: Incident) {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    try {
      const updated = await resolveIncident(incident._id, token);
      setSelectedIncident(updated);
      setStatusMessage('Incident marked as resolved.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not resolve incident');
    }
  }

  async function handleRouteToHospital(hospital: Hospital) {
    const origin = userLocation ?? center;
    try {
      const route = await fetchDrivingRoute(origin, hospital.coordinates);
      setActiveRoute(route);
      setStatusMessage(
        `Route to ${hospital.name}: ${(route.distanceMeters / 1000).toFixed(1)} km (~${Math.ceil(route.durationSeconds / 60)} min)`
      );
    } catch {
      setStatusMessage('Unable to fetch driving route from OSRM.');
    }
  }

  function handleStartReport() {
    if (!token) {
      setAuthOpen(true);
      return;
    }
    setPickMode(true);
    setStatusMessage('Tap on the map where the accident or pothole is located.');
  }

  function handleLogout() {
    window.localStorage.removeItem('roadalert_token');
    setToken(null);
    setUser(null);
    setPushEnabled(false);
  }

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Navigation & Emergency Call Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight text-white">RoadAlert India</h1>
            <p className="text-[11px] text-slate-400">Live Accident & Hazard Response</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="tel:112"
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white shadow hover:bg-red-500"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Call 112 (Emergency)
          </a>
          <a
            href="tel:108"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow hover:bg-emerald-500"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Call 108 (Ambulance)
          </a>

          <button
            type="button"
            onClick={handleEnablePush}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${pushEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
          >
            {pushEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            {pushEnabled ? 'Alerts On' : 'Enable Alerts'}
          </button>

          {user ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              {user.name}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Main Split View */}
      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Sidebar */}
        <aside className="flex w-full flex-col gap-4 overflow-y-auto border-b border-slate-800 bg-slate-900/70 p-4 md:w-96 md:border-b-0 md:border-r">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleStartReport}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-red-500"
            >
              <MapPin className="h-4 w-4" />
              {pickMode ? 'Tap Map to Pin...' : 'Report Incident'}
            </button>
            <button
              type="button"
              onClick={locateUser}
              title="Use my current location and refresh nearby incidents and hospitals"
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-300 hover:bg-slate-700"
            >
              <MapPin className="h-4 w-4" />
            </button>
          </div>

          {statusMessage && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {statusMessage}
            </div>
          )}

          {/* Selected Incident Detail */}
          {selectedIncident && (
            <section className="rounded-xl border border-slate-700 bg-slate-800/80 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${selectedIncident.type === 'accident'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-amber-500/20 text-amber-300'
                      }`}
                  >
                    {selectedIncident.type} • {selectedIncident.severity}
                  </span>
                  <p className="mt-1.5 text-sm font-medium text-white">
                    {selectedIncident.description}
                  </p>
                  {selectedIncident.address && (
                    <p className="mt-0.5 text-xs text-slate-400">{selectedIncident.address}</p>
                  )}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                <span>Status: {selectedIncident.status}</span>
                <span>Responders: {selectedIncident.responders.length}</span>
              </div>

              {selectedIncident.status !== 'resolved' && (
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleRespond(selectedIncident)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    <HandHelping className="h-4 w-4" />
                    I can help
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolve(selectedIncident)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/30"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Resolve
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Nearby Incidents List */}
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Nearby Incidents ({incidents.length})
            </h2>
            {incidents.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400">
                No incidents reported nearby. Stay safe!
              </p>
            ) : (
              <div className="space-y-2">
                {incidents.map((inc) => (
                  <button
                    key={inc._id}
                    type="button"
                    onClick={() => {
                      setSelectedIncident(inc);
                      setCenter(inc.location.coordinates);
                      loadNearbyData(inc.location.coordinates);
                    }}
                    className={`w-full rounded-lg border p-2.5 text-left transition ${selectedIncident?._id === inc._id
                        ? 'border-red-500 bg-slate-800'
                        : 'border-slate-800 bg-slate-900 hover:border-slate-700'
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-red-400">
                        {inc.type} • {inc.severity}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {inc.responders.length} helping
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-200">{inc.description}</p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Nearest Hospitals (Top 5) */}
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Cross className="h-3.5 w-3.5 text-emerald-400" />
              Top {Math.min(5, hospitals.length || 5)} Nearest Hospitals
            </h2>
            <div className="space-y-2">
              {hospitals.slice(0, 5).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 p-2.5"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-white">{h.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {h.distanceKm} km away{h.phone ? ` • ${h.phone}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRouteToHospital(h)}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-600/20 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-600/30"
                  >
                    <Navigation className="h-3 w-3" />
                    Route
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Nearest Police Stations */}
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <ShieldAlert className="h-3.5 w-3.5 text-indigo-400" />
              Nearby Police Stations ({policeStations.length})
            </h2>
            <div className="space-y-2">
              {policeStations.slice(0, 5).map((ps) => (
                <div
                  key={ps.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 p-2.5"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-white">{ps.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {ps.distanceKm} km away • {ps.phone || '112'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={`tel:${ps.phone || '112'}`}
                      className="rounded bg-indigo-600/20 px-2 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-600/30"
                    >
                      Call
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRouteToHospital(ps)}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <Navigation className="h-3 w-3" />
                      Route
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Map Area */}
        <main className="relative flex-1">
          <RoadMap
            center={center}
            userLocation={userLocation}
            incidents={incidents}
            hospitals={hospitals}
            policeStations={policeStations}
            selectedIncident={selectedIncident}
            activeRoute={activeRoute}
            pickMode={pickMode}
            onSelectIncident={(inc) => {
              setSelectedIncident(inc);
              setActiveRoute(null);
            }}
            onPickLocation={(coords) => {
              setPickMode(false);
              setReportCoords(coords);
              setReportOpen(true);
              setStatusMessage(null);
            }}
          />
        </main>
      </div>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(newToken, newUser) => {
          window.localStorage.setItem('roadalert_token', newToken);
          setToken(newToken);
          setUser(newUser);
        }}
      />

      <ReportModal
        open={reportOpen}
        coordinates={reportCoords}
        onClose={() => setReportOpen(false)}
        onSubmit={async (payload) => {
          if (!token) return;
          const created = await createIncident(payload, token);
          setSelectedIncident(created);
          setCenter(created.location.coordinates);
          setStatusMessage('Incident reported and nearby users notified!');
        }}
      />
    </div>
  );
}





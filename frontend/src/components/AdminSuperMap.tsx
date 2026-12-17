'use client';

import { useEffect } from 'react';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import type { AdminReport } from '@/lib/adminApi';
import { toLeafletLatLng, type GeoCoordinates } from '@/lib/types';

interface AdminSuperMapProps {
  reports: AdminReport[];
  canWrite: boolean;
  onInspect: (id: string) => void;
  onVerifyResolved: (id: string) => void;
}

const INDIA_CENTER: GeoCoordinates = [78.9629, 20.5937];

function FitReportsBounds({ reports }: { reports: AdminReport[] }) {
  const map = useMap();
  useEffect(() => {
    if (reports.length === 0) return;
    if (reports.length === 1) {
      map.setView(toLeafletLatLng(reports[0].location.coordinates), 13);
      return;
    }
    const bounds = reports.map((r) => toLeafletLatLng(r.location.coordinates));
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
  }, [reports, map]);
  return null;
}

function getMarkerColor(r: AdminReport): string {
  if (r.verifiedResolved) return '#10b981'; // emerald: verified & removed from public
  if (r.status === 'resolved') return '#a855f7'; // purple: resolved, awaiting admin verification
  if (r.status === 'responding') return '#38bdf8'; // sky: responders on the way
  return r.type === 'accident' ? '#ef4444' : '#f59e0b'; // red accident / amber pothole
}

export default function AdminSuperMap({
  reports,
  canWrite,
  onInspect,
  onVerifyResolved,
}: AdminSuperMapProps) {
  return (
    <div className="relative h-[calc(100vh-220px)] min-h-[460px] w-full overflow-hidden rounded-xl border border-slate-800">
      <MapContainer
        center={toLeafletLatLng(INDIA_CENTER)}
        zoom={5}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <FitReportsBounds reports={reports} />

        {reports.map((r) => {
          const color = getMarkerColor(r);
          return (
            <CircleMarker
              key={r._id}
              center={toLeafletLatLng(r.location.coordinates)}
              radius={10}
              pathOptions={{
                color: '#ffffff',
                weight: 2,
                fillColor: color,
                fillOpacity: r.verifiedResolved ? 0.55 : 0.9,
              }}
            >
              <Popup>
                <div className="min-w-[200px] text-slate-900">
                  <p className="text-xs font-bold uppercase">
                    {r.type} • {r.adminSeverity ?? r.severity} • Priority {r.priorityScore}
                  </p>
                  <p className="mt-1 text-sm">{r.description}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Status: <strong>{r.status}</strong> | Review: <strong>{r.reviewStatus}</strong>
                  </p>
                  {r.verifiedResolved && (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Verified Resolved (Hidden from Public)
                    </p>
                  )}
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInspect(r._id)}
                      className="rounded bg-slate-800 px-2 py-1 text-xs font-semibold text-white"
                    >
                      Inspect
                    </button>
                    {canWrite && !r.verifiedResolved && (
                      <button
                        type="button"
                        onClick={() => onVerifyResolved(r._id)}
                        className="rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white"
                      >
                        Verify Resolved & Remove
                      </button>
                    )}
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap gap-2 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-[11px] text-slate-200 shadow">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Accident
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Pothole
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-sky-400" /> Responding
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-500" /> Resolved (Verify)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Verified & Removed
        </span>
      </div>
    </div>
  );
}

'use client';

import { useEffect } from 'react';
import {
  CircleMarker,
  MapContainer,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import {
  toGeoJsonCoordinates,
  toLeafletLatLng,
  type GeoCoordinates,
  type Hospital,
  type Incident,
  type PoliceStation,
  type RouteResult,
} from '@/lib/types';

interface RoadMapProps {
  center: GeoCoordinates;
  userLocation: GeoCoordinates | null;
  incidents: Incident[];
  hospitals: Hospital[];
  policeStations: PoliceStation[];
  selectedIncident: Incident | null;
  activeRoute: RouteResult | null;
  pickMode: boolean;
  onSelectIncident: (incident: Incident) => void;
  onPickLocation: (coords: GeoCoordinates) => void;
}

function MapController({ center }: { center: GeoCoordinates }) {
  const map = useMap();
  useEffect(() => {
    map.setView(toLeafletLatLng(center), map.getZoom(), { animate: true });
  }, [center, map]);
  return null;
}

function MapClickHandler({
  pickMode,
  onPickLocation,
}: {
  pickMode: boolean;
  onPickLocation: (coords: GeoCoordinates) => void;
}) {
  useMapEvents({
    click(e) {
      if (pickMode) {
        onPickLocation(toGeoJsonCoordinates([e.latlng.lat, e.latlng.lng]));
      }
    },
  });
  return null;
}

export default function RoadMap({
  center,
  userLocation,
  incidents,
  hospitals,
  policeStations,
  selectedIncident,
  activeRoute,
  pickMode,
  onSelectIncident,
  onPickLocation,
}: RoadMapProps) {
  const routePositions = activeRoute
    ? activeRoute.geometry.coordinates.map((coord) => toLeafletLatLng(coord))
    : [];

  return (
    <div className={`relative h-full w-full ${pickMode ? 'cursor-crosshair' : ''}`}>
      <MapContainer
        center={toLeafletLatLng(center)}
        zoom={13}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapController center={center} />
        <MapClickHandler pickMode={pickMode} onPickLocation={onPickLocation} />

        {userLocation && (
          <CircleMarker
            center={toLeafletLatLng(userLocation)}
            radius={9}
            pathOptions={{
              color: '#ffffff',
              weight: 3,
              fillColor: '#3b82f6',
              fillOpacity: 1,
            }}
          >
            <Popup>Your Location</Popup>
          </CircleMarker>
        )}

        {incidents.map((incident) => {
          const isSelected = selectedIncident?._id === incident._id;
          const color =
            incident.status === 'resolved'
              ? '#22c55e'
              : incident.type === 'accident'
                ? '#ef4444'
                : '#f59e0b';

          return (
            <CircleMarker
              key={incident._id}
              center={toLeafletLatLng(incident.location.coordinates)}
              radius={isSelected ? 13 : 10}
              pathOptions={{
                color: isSelected ? '#ffffff' : color,
                weight: isSelected ? 3 : 2,
                fillColor: color,
                fillOpacity: 0.85,
              }}
              eventHandlers={{
                click: () => onSelectIncident(incident),
              }}
            >
              <Popup>
                <div className="min-w-[160px] text-slate-900">
                  <p className="font-bold uppercase text-xs">
                    {incident.type} • {incident.severity}
                  </p>
                  <p className="mt-1 text-sm">{incident.description}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    Responders: {incident.responders.length} • {incident.status}
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {hospitals.map((hospital) => (
          <CircleMarker
            key={hospital.id}
            center={toLeafletLatLng(hospital.coordinates)}
            radius={8}
            pathOptions={{
              color: '#ffffff',
              weight: 2,
              fillColor: '#10b981',
              fillOpacity: 0.95,
            }}
          >
            <Popup>
              <div className="text-slate-900">
                <p className="font-semibold text-sm">{hospital.name}</p>
                <p className="text-xs text-slate-600">{hospital.distanceKm} km away</p>
                {hospital.phone && (
                  <a
                    href={`tel:${hospital.phone}`}
                    className="mt-1 inline-block text-xs font-semibold text-emerald-700 underline"
                  >
                    Call {hospital.phone}
                  </a>
                )}
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {policeStations.map((ps) => (
          <CircleMarker
            key={ps.id}
            center={toLeafletLatLng(ps.coordinates)}
            radius={8}
            pathOptions={{
              color: '#ffffff',
              weight: 2,
              fillColor: '#6366f1',
              fillOpacity: 0.95,
            }}
          >
            <Popup>
              <div className="text-slate-900">
                <p className="font-semibold text-sm">{ps.name}</p>
                <p className="text-xs text-slate-600">Police Station • {ps.distanceKm} km away</p>
                <a
                  href={`tel:${ps.phone || '112'}`}
                  className="mt-1 inline-block text-xs font-semibold text-indigo-700 underline"
                >
                  Call {ps.phone || '112'}
                </a>
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {routePositions.length > 1 && (
          <Polyline
            positions={routePositions}
            pathOptions={{ color: '#38bdf8', weight: 5, opacity: 0.9 }}
          />
        )}
      </MapContainer>

      {pickMode && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-[400] -translate-x-1/2 rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg">
          Click anywhere on the map to place the incident pin
        </div>
      )}
    </div>
  );
}

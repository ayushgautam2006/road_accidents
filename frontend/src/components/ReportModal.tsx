'use client';

import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { GeoCoordinates, IncidentSeverity, IncidentType } from '@/lib/types';

interface ReportModalProps {
  open: boolean;
  coordinates: GeoCoordinates;
  onClose: () => void;
  onSubmit: (payload: {
    type: IncidentType;
    severity: IncidentSeverity;
    description: string;
    coordinates: GeoCoordinates;
    address?: string;
  }) => Promise<void>;
}

export function ReportModal({ open, coordinates, onClose, onSubmit }: ReportModalProps) {
  const [type, setType] = useState<IncidentType>('accident');
  const [severity, setSeverity] = useState<IncidentSeverity>('high');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        type,
        severity,
        description,
        coordinates,
        address: address.trim() || undefined,
      });
      setDescription('');
      setAddress('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-400">
            <AlertTriangle className="h-5 w-5" />
            <h2 className="text-lg font-semibold text-white">Report Road Incident</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 rounded-lg bg-slate-800 px-3 py-2 text-xs text-slate-300">
          Location (lng, lat): <span className="font-mono">{coordinates[0].toFixed(5)}, {coordinates[1].toFixed(5)}</span>
        </p>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('accident')}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                type === 'accident'
                  ? 'border-red-500 bg-red-600/20 text-red-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              Accident
            </button>
            <button
              type="button"
              onClick={() => setType('pothole')}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                type === 'pothole'
                  ? 'border-amber-500 bg-amber-600/20 text-amber-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              Pothole / Hazard
            </button>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Severity</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical (Immediate Medical Help)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
            <textarea
              required
              minLength={3}
              maxLength={500}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Car-bike collision near flyover exit, 1 injured"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Landmark / Road Name (optional)
            </label>
            <input
              type="text"
              maxLength={200}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="NH-48 near Dhaula Kuan"
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            {submitting ? 'Submitting Alert...' : 'Broadcast Alert'}
          </button>
        </form>
      </div>
    </div>
  );
}

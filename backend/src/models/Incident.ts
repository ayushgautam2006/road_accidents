import mongoose, { Document, Schema, Types } from 'mongoose';
import type { GeoPoint } from './User.js';

export type IncidentType = 'accident' | 'pothole';
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'active' | 'responding' | 'resolved';

export interface ResponderEntry {
  user: Types.ObjectId;
  name: string;
  respondedAt: Date;
  etaMinutes?: number;
  location?: GeoPoint;
}

export interface IIncident extends Document {
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  description: string;
  address?: string;
  location: GeoPoint;
  reporter: Types.ObjectId;
  responders: ResponderEntry[];
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const geoPointSchema = new Schema<GeoPoint>(
  {
    type: {
      type: String,
      enum: ['Point'],
      required: true,
      default: 'Point',
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (coords: number[]) =>
          Array.isArray(coords) &&
          coords.length === 2 &&
          coords[0] >= -180 &&
          coords[0] <= 180 &&
          coords[1] >= -90 &&
          coords[1] <= 90,
        message: 'Coordinates must be [longitude, latitude] within valid bounds',
      },
    },
  },
  { _id: false }
);

const responderSchema = new Schema<ResponderEntry>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    respondedAt: { type: Date, default: Date.now },
    etaMinutes: { type: Number },
    location: { type: geoPointSchema, required: false },
  },
  { _id: false }
);

const incidentSchema = new Schema<IIncident>(
  {
    type: { type: String, enum: ['accident', 'pothole'], required: true },
    severity: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'responding', 'resolved'],
      default: 'active',
      required: true,
    },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    address: { type: String, trim: true, maxlength: 200 },
    location: { type: geoPointSchema, required: true },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    responders: { type: [responderSchema], default: [] },
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

incidentSchema.index({ location: '2dsphere' });
incidentSchema.index({ status: 1, createdAt: -1 });

export const Incident = mongoose.model<IIncident>('Incident', incidentSchema);

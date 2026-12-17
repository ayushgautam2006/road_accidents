import mongoose, { Document, Schema, Types } from 'mongoose';
import type { GeoPoint } from './User.js';

export type IncidentType = 'accident' | 'pothole';
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type AdminSeverity = 'minor' | 'major' | 'critical';
export type IncidentStatus = 'active' | 'responding' | 'resolved';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'escalated';

export const REPORT_FLAGS = [
  'suspected_spam',
  'duplicate',
  'wrong_location',
  'needs_followup',
] as const;
export type ReportFlag = (typeof REPORT_FLAGS)[number];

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
  adminSeverity?: AdminSeverity | null;
  status: IncidentStatus;
  reviewStatus: ReviewStatus;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewNotes?: string;
  flags: string[];
  priorityScore: number;
  confirmations: number;
  denials: number;
  photoUrl?: string;
  mergedInto?: Types.ObjectId;
  notificationRecipientCount: number;
  description: string;
  address?: string;
  location: GeoPoint;
  reporter: Types.ObjectId;
  responders: ResponderEntry[];
  resolvedAt?: Date;
  verifiedResolved: boolean;
  verifiedResolvedBy?: Types.ObjectId;
  verifiedResolvedAt?: Date;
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
    adminSeverity: {
      type: String,
      enum: ['minor', 'major', 'critical'],
      default: null,
    },
    status: {
      type: String,
      enum: ['active', 'responding', 'resolved'],
      default: 'active',
      required: true,
    },
    reviewStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'escalated'],
      default: 'pending',
      required: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser' },
    reviewedAt: { type: Date },
    reviewNotes: { type: String, trim: true, maxlength: 1000 },
    flags: { type: [String], default: [] },
    priorityScore: { type: Number, default: 0, min: 0, max: 100 },
    confirmations: { type: Number, default: 0, min: 0 },
    denials: { type: Number, default: 0, min: 0 },
    photoUrl: { type: String, trim: true },
    mergedInto: { type: Schema.Types.ObjectId, ref: 'Incident' },
    notificationRecipientCount: { type: Number, default: 0, min: 0 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    address: { type: String, trim: true, maxlength: 200 },
    location: { type: geoPointSchema, required: true },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    responders: { type: [responderSchema], default: [] },
    resolvedAt: { type: Date },
    verifiedResolved: { type: Boolean, default: false, index: true },
    verifiedResolvedBy: { type: Schema.Types.ObjectId, ref: 'AdminUser' },
    verifiedResolvedAt: { type: Date },
  },
  { timestamps: true }
);

incidentSchema.index({ location: '2dsphere' });
incidentSchema.index({ status: 1, createdAt: -1 });
incidentSchema.index({ reviewStatus: 1, priorityScore: -1, createdAt: -1 });
incidentSchema.index({ flags: 1 });
incidentSchema.index({ description: 'text', address: 'text' });

export const Incident = mongoose.model<IIncident>('Incident', incidentSchema);

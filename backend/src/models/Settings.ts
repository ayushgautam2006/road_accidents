import mongoose, { Document, Schema } from 'mongoose';

export interface ISettings extends Document {
  key: string;
  notificationRadiusKm: number;
  incidentExpiryHours: number;
  confirmationsThreshold: number;
  denialsThreshold: number;
  shadowBanTrustThreshold: number;
  updatedAt: Date;
  createdAt: Date;
}

const settingsSchema = new Schema<ISettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    notificationRadiusKm: { type: Number, default: 10, min: 0.5, max: 100 },
    incidentExpiryHours: { type: Number, default: 24, min: 1, max: 720 },
    confirmationsThreshold: { type: Number, default: 3, min: 1, max: 100 },
    denialsThreshold: { type: Number, default: 3, min: 1, max: 100 },
    shadowBanTrustThreshold: { type: Number, default: 15, min: 0, max: 100 },
  },
  { timestamps: true }
);

export const Settings = mongoose.model<ISettings>('Settings', settingsSchema);

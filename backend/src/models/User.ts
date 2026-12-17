import mongoose, { Document, Schema } from 'mongoose';

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
}

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  phone?: string;
  alertRadiusKm: number;
  trustScore: number;
  isBanned: boolean;
  bannedReason?: string;
  bannedAt?: Date;
  lastKnownLocation?: GeoPoint;
  pushSubscriptions: PushSubscriptionRecord[];
  createdAt: Date;
  updatedAt: Date;
}

const pushSubscriptionSchema = new Schema<PushSubscriptionRecord>(
  {
    endpoint: { type: String, required: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
  },
  { _id: false }
);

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

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    phone: { type: String, trim: true },
    alertRadiusKm: { type: Number, default: 5, min: 0.5, max: 50 },
    trustScore: { type: Number, default: 50, min: 0, max: 100 },
    isBanned: { type: Boolean, default: false, index: true },
    bannedReason: { type: String, trim: true },
    bannedAt: { type: Date },
    lastKnownLocation: { type: geoPointSchema, required: false },
    pushSubscriptions: { type: [pushSubscriptionSchema], default: [] },
  },
  { timestamps: true }
);

userSchema.index({ lastKnownLocation: '2dsphere' });

export const User = mongoose.model<IUser>('User', userSchema);

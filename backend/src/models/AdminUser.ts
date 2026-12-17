import mongoose, { Document, Schema } from 'mongoose';

export type AdminRole = 'superadmin' | 'moderator' | 'analyst';

export interface IAdminUser extends Document {
  email: string;
  passwordHash: string;
  name: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt?: Date;
  failedLoginAttempts: number;
  lockedUntil?: Date | null;
  totpEnabled: boolean;
  totpSecret?: string;
  createdAt: Date;
  updatedAt: Date;
}

const adminUserSchema = new Schema<IAdminUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ['superadmin', 'moderator', 'analyst'],
      required: true,
      default: 'analyst',
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    totpEnabled: { type: Boolean, default: false },
    totpSecret: { type: String },
  },
  { timestamps: true }
);

export const AdminUser = mongoose.model<IAdminUser>('AdminUser', adminUserSchema);

import type { AdminRole } from '../models/AdminUser.js';

/**
 * Masks phone numbers (e.g. +91 98••••••12) for everyone except superadmin.
 */
export function maskPhone(phone: string | undefined | null, role: AdminRole): string | undefined {
  if (!phone) return undefined;
  if (role === 'superadmin') return phone;

  const trimmed = phone.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }

  // Keep optional country code prefix (e.g. +91 ) + first 2 digits and last 2 digits
  const match = trimmed.match(/^(\+\d{1,3}[\s-]?)?(.*)$/);
  const prefix = match?.[1] ?? '';
  const body = (match?.[2] ?? trimmed).replace(/\s+/g, '');

  if (body.length <= 4) {
    return `${prefix}${'•'.repeat(body.length)}`;
  }

  const start = body.slice(0, 2);
  const end = body.slice(-2);
  const maskedMiddle = '•'.repeat(Math.max(4, body.length - 4));
  return `${prefix}${start}${maskedMiddle}${end}`;
}

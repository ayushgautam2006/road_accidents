import type { GeoCoordinates, IncidentSeverity, IncidentStatus, IncidentType } from './types';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');

export type AdminRole = 'superadmin' | 'moderator' | 'analyst';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'escalated';
export type AdminSeverity = 'minor' | 'major' | 'critical';

export interface AdminProfile {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  totpEnabled?: boolean;
}

export interface AdminReport {
  _id: string;
  type: IncidentType;
  severity: IncidentSeverity;
  adminSeverity?: AdminSeverity | null;
  status: IncidentStatus;
  reviewStatus: ReviewStatus;
  reviewNotes?: string;
  flags: string[];
  priorityScore: number;
  confirmations: number;
  denials: number;
  photoUrl?: string;
  description: string;
  address?: string;
  location: { type: 'Point'; coordinates: GeoCoordinates };
  reporter?: {
    _id: string;
    name: string;
    email?: string;
    phone?: string;
    trustScore: number;
    isBanned?: boolean;
  };
  responders: Array<{ user: string; name: string; respondedAt: string; etaMinutes?: number }>;
  verifiedResolved?: boolean;
  verifiedResolvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReportDetail {
  report: AdminReport;
  reporterSummary: {
    id: string;
    trustScore: number;
    totalReports: number;
    rejectedReports: number;
  };
  votes: { confirmations: number; denials: number };
  responders: Array<{ user: string; name: string; respondedAt: string; etaMinutes?: number }>;
  notificationRecipientCount: number;
  nearbySimilar: AdminReport[];
  auditHistory: AuditLogEntry[];
}

export interface AdminUserRecord {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  trustScore: number;
  isBanned: boolean;
  bannedReason?: string;
  createdAt: string;
}

export interface AdminOverviewStats {
  activeReports: number;
  pendingReview: number;
  counts: { last24h: number; last7d: number; last30d: number };
  avgTimeToReviewMinutes: number | null;
  avgTimeToFirstResponderMinutes: number | null;
  reviewOutcome: {
    approvedCount: number;
    rejectedCount: number;
    verifiedPercent: number;
    rejectedPercent: number;
  };
}

export interface AuditLogEntry {
  _id: string;
  adminId: string;
  adminEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip: string;
  timestamp: string;
}

export interface SystemSettings {
  notificationRadiusKm: number;
  incidentExpiryHours: number;
  confirmationsThreshold: number;
  denialsThreshold: number;
  shadowBanTrustThreshold: number;
}

async function adminRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      totpRequired?: boolean;
      status?: number;
    };
    err.totpRequired = Boolean(data.totpRequired);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function adminLogin(body: {
  email: string;
  password: string;
  totpCode?: string;
}): Promise<{ accessToken: string; admin: AdminProfile }> {
  return adminRequest('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function adminRefresh(): Promise<{ accessToken: string }> {
  return adminRequest('/api/admin/auth/refresh', { method: 'POST' });
}

export async function adminLogout(): Promise<void> {
  await adminRequest('/api/admin/auth/logout', { method: 'POST' });
}

export async function fetchAdminOverview(token: string): Promise<AdminOverviewStats> {
  return adminRequest('/api/admin/stats/overview', {}, token);
}

export async function fetchAdminReports(
  token: string,
  params: { reviewStatus?: string; type?: string; q?: string; sortBy?: string; limit?: number } = {}
): Promise<{ reports: AdminReport[]; nextCursor: string | null }> {
  const qs = new URLSearchParams();
  if (params.reviewStatus) qs.set('reviewStatus', params.reviewStatus);
  if (params.type) qs.set('type', params.type);
  if (params.q) qs.set('q', params.q);
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  qs.set('limit', String(params.limit ?? 50));
  return adminRequest(`/api/admin/reports?${qs.toString()}`, {}, token);
}

export async function fetchAdminReportDetail(
  token: string,
  id: string
): Promise<AdminReportDetail> {
  return adminRequest(`/api/admin/reports/${id}`, {}, token);
}

export async function reviewAdminReport(
  token: string,
  id: string,
  body: {
    reviewStatus: ReviewStatus;
    adminSeverity?: AdminSeverity | null;
    flags?: string[];
    notes?: string;
  }
): Promise<{ report: AdminReport }> {
  return adminRequest(
    `/api/admin/reports/${id}/review`,
    { method: 'PATCH', body: JSON.stringify(body) },
    token
  );
}

export async function bulkAdminReports(
  token: string,
  body: { ids: string[]; action: 'approve' | 'reject' | 'flag'; flag?: string; notes?: string }
): Promise<{ matched: number; modified: number }> {
  return adminRequest(
    '/api/admin/reports/bulk',
    { method: 'POST', body: JSON.stringify(body) },
    token
  );
}

export async function verifyResolvedReport(
  token: string,
  id: string,
  notes?: string
): Promise<{ report: AdminReport }> {
  return adminRequest(
    `/api/admin/reports/${id}/verify-resolved`,
    { method: 'POST', body: JSON.stringify(notes ? { notes } : {}) },
    token
  );
}

export async function fetchAdminUsers(
  token: string,
  params: { q?: string; banned?: string } = {}
): Promise<{ users: AdminUserRecord[] }> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.banned) qs.set('banned', params.banned);
  return adminRequest(`/api/admin/users?${qs.toString()}`, {}, token);
}

export async function updateAdminUser(
  token: string,
  id: string,
  body: { isBanned?: boolean; bannedReason?: string; trustScore?: number }
): Promise<{ user: AdminUserRecord }> {
  return adminRequest(
    `/api/admin/users/${id}`,
    { method: 'PATCH', body: JSON.stringify(body) },
    token
  );
}

export async function fetchAdminAuditLogs(
  token: string,
  page = 1
): Promise<{ logs: AuditLogEntry[]; total: number }> {
  return adminRequest(`/api/admin/audit-logs?page=${page}&limit=50`, {}, token);
}

export async function fetchAdminSettings(token: string): Promise<{ settings: SystemSettings }> {
  return adminRequest('/api/admin/settings', {}, token);
}

export async function updateAdminSettings(
  token: string,
  body: Partial<SystemSettings>
): Promise<{ settings: SystemSettings }> {
  return adminRequest(
    '/api/admin/settings',
    { method: 'PATCH', body: JSON.stringify(body) },
    token
  );
}

export async function downloadReportsCsv(token: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/admin/export/reports.csv`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Failed to export CSV');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'roadalert-reports.csv';
  a.click();
  URL.revokeObjectURL(url);
}

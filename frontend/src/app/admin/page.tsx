'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  FileText,
  LogOut,
  Map as MapIcon,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  adminLogin,
  adminLogout,
  bulkAdminReports,
  downloadReportsCsv,
  fetchAdminAuditLogs,
  fetchAdminOverview,
  fetchAdminReportDetail,
  fetchAdminReports,
  fetchAdminSettings,
  fetchAdminUsers,
  reviewAdminReport,
  updateAdminSettings,
  updateAdminUser,
  verifyResolvedReport,
  type AdminOverviewStats,
  type AdminProfile,
  type AdminReport,
  type AdminReportDetail,
  type AdminSeverity,
  type AdminUserRecord,
  type AuditLogEntry,
  type ReviewStatus,
  type SystemSettings,
} from '@/lib/adminApi';

const AdminSuperMap = dynamic(() => import('@/components/AdminSuperMap'), { ssr: false });

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
const REPORT_FLAGS = ['suspected_spam', 'duplicate', 'wrong_location', 'needs_followup'] as const;

type TabKey = 'overview' | 'map' | 'reports' | 'users' | 'audit' | 'settings';

export default function AdminDashboardPage() {
  const [token, setToken] = useState<string | null>(null);
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [socketConnected, setSocketConnected] = useState(false);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpRequired, setTotpRequired] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Data state
  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [detail, setDetail] = useState<AdminReportDetail | null>(null);

  // Review form state
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>('approved');
  const [adminSeverity, setAdminSeverity] = useState<string>('');
  const [reviewFlags, setReviewFlags] = useState<string[]>([]);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Users, Audit, Settings
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [mapFilter, setMapFilter] = useState<'all' | 'active' | 'needs_verify' | 'verified'>('all');
  const [banner, setBanner] = useState<string | null>(null);

  const canWrite = admin?.role === 'moderator' || admin?.role === 'superadmin';
  const isSuperadmin = admin?.role === 'superadmin';

  const loadAllForTab = useCallback(
    async (tok: string, tab: TabKey, role: AdminProfile['role']) => {
      try {
        if (tab === 'overview') {
          setOverview(await fetchAdminOverview(tok));
        } else if (tab === 'map') {
          const res = await fetchAdminReports(tok, { limit: 300, sortBy: 'createdAt' });
          setReports(res.reports);
        } else if (tab === 'reports') {
          const res = await fetchAdminReports(tok, {
            reviewStatus: filterStatus || undefined,
            q: searchQuery || undefined,
          });
          setReports(res.reports);
        } else if (tab === 'users') {
          const res = await fetchAdminUsers(tok, { q: userSearch || undefined });
          setUsers(res.users);
        } else if (tab === 'audit' && role === 'superadmin') {
          const res = await fetchAdminAuditLogs(tok);
          setAuditLogs(res.logs);
        } else if (tab === 'settings' && role === 'superadmin') {
          const res = await fetchAdminSettings(tok);
          setSettings(res.settings);
        }
      } catch (err) {
        setBanner(err instanceof Error ? err.message : 'Failed to load data');
      }
    },
    [filterStatus, searchQuery, userSearch]
  );

  useEffect(() => {
    if (token && admin) {
      loadAllForTab(token, activeTab, admin.role);
    }
  }, [token, admin, activeTab, loadAllForTab]);

  // Live /admin Socket.IO namespace
  useEffect(() => {
    if (!token || !admin) return;
    const socket = io(`${SOCKET_URL}/admin`, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('report:new', () => {
      setBanner('New report arrived in moderation queue.');
      loadAllForTab(token, activeTab, admin.role);
    });
    socket.on('report:reviewed', () => {
      loadAllForTab(token, activeTab, admin.role);
    });
    socket.on('user:banned', () => {
      if (activeTab === 'users') loadAllForTab(token, 'users', admin.role);
    });

    return () => {
      socket.disconnect();
    };
  }, [token, admin, activeTab, loadAllForTab]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await adminLogin({
        email,
        password,
        totpCode: totpCode.trim() || undefined,
      });
      setToken(res.accessToken);
      setAdmin(res.admin);
      setTotpRequired(false);
    } catch (err) {
      const e2 = err as Error & { totpRequired?: boolean };
      if (e2.totpRequired) setTotpRequired(true);
      setAuthError(e2.message);
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await adminLogout().catch(() => {});
    setToken(null);
    setAdmin(null);
    setDetail(null);
  }

  async function openReportDetail(id: string) {
    if (!token) return;
    try {
      const d = await fetchAdminReportDetail(token, id);
      setDetail(d);
      setReviewStatus(d.report.reviewStatus);
      setAdminSeverity(d.report.adminSeverity ?? '');
      setReviewFlags(d.report.flags ?? []);
      setReviewNotes(d.report.reviewNotes ?? '');
      setReviewError(null);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to load report');
    }
  }

  async function handleReviewSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !detail) return;
    setReviewError(null);
    try {
      await reviewAdminReport(token, detail.report._id, {
        reviewStatus,
        adminSeverity: (adminSeverity || null) as AdminSeverity | null,
        flags: reviewFlags,
        notes: reviewNotes.trim() || undefined,
      });
      setBanner('Report review saved.');
      setDetail(null);
      loadAllForTab(token, 'reports', admin!.role);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Review failed');
    }
  }

  async function handleBulk(action: 'approve' | 'reject' | 'flag') {
    if (!token || selectedIds.length === 0) return;
    try {
      const res = await bulkAdminReports(token, { ids: selectedIds, action });
      setBanner(`Bulk ${action}: ${res.modified} report(s) updated.`);
      setSelectedIds([]);
      loadAllForTab(token, 'reports', admin!.role);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Bulk action failed');
    }
  }

  async function handleVerifyResolved(id: string) {
    if (!token || !admin) return;
    try {
      await verifyResolvedReport(token, id, 'Verified resolved by admin and removed from public map');
      setBanner('Accident verified as resolved and removed from normal users.');
      setDetail(null);
      loadAllForTab(token, activeTab, admin.role);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to verify resolved report');
    }
  }

  async function handleToggleBan(u: AdminUserRecord) {
    if (!token) return;
    const nextBan = !u.isBanned;
    const reason = nextBan
      ? window.prompt('Reason for banning user:', 'Repeated spam reports') || 'Banned by moderator'
      : undefined;
    try {
      await updateAdminUser(token, u._id, { isBanned: nextBan, bannedReason: reason });
      setBanner(nextBan ? `Banned ${u.name}` : `Unbanned ${u.name}`);
      loadAllForTab(token, 'users', admin!.role);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to update user');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !settings) return;
    try {
      const res = await updateAdminSettings(token, settings);
      setSettings(res.settings);
      setBanner('System settings updated and audited.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Failed to update settings');
    }
  }

  // Unauthenticated Login View
  if (!token || !admin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600 text-white">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">RoadAlert Admin</h1>
                <p className="text-xs text-slate-400">Moderation & Operations Portal</p>
              </div>
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Map
            </Link>
          </div>

          {authError && (
            <div className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@roadalert.in"
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
              />
            </div>

            {totpRequired && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  TOTP 2FA Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-mono text-sm text-white focus:border-red-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {authLoading ? 'Signing in...' : 'Sign In to Admin'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-white">RoadAlert Admin</h1>
            <p className="text-[11px] text-slate-400">
              {admin.name} • <span className="uppercase text-sky-400">{admin.role}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              socketConnected
                ? 'bg-emerald-500/10 text-emerald-300'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                socketConnected ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            {socketConnected ? 'Live /admin' : 'Offline'}
          </span>

          <Link
            href="/"
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            Public Map
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="flex flex-wrap gap-1 border-b border-slate-800 bg-slate-900/60 px-5 py-2">
        {(
          [
            { key: 'overview', label: 'Overview', icon: Activity, show: true },
            { key: 'map', label: 'Super Map', icon: MapIcon, show: true },
            { key: 'reports', label: 'Moderation Queue', icon: AlertTriangle, show: true },
            { key: 'users', label: 'Users', icon: Users, show: true },
            { key: 'audit', label: 'Audit Logs', icon: FileText, show: isSuperadmin },
            { key: 'settings', label: 'Settings', icon: SettingsIcon, show: isSuperadmin },
          ] as const
        )
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === t.key
                    ? 'bg-red-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
      </nav>

      {banner && (
        <div className="mx-5 mt-4 flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-sky-200">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-sky-300">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <main className="flex-1 p-5">
        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && overview && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Active Reports" value={overview.activeReports} />
            <StatCard label="Pending Review" value={overview.pendingReview} highlight />
            <StatCard label="Last 24h / 7d" value={`${overview.counts.last24h} / ${overview.counts.last7d}`} />
            <StatCard
              label="Verified vs Rejected"
              value={`${overview.reviewOutcome.verifiedPercent}% / ${overview.reviewOutcome.rejectedPercent}%`}
            />
            <StatCard
              label="Avg Time to Review"
              value={
                overview.avgTimeToReviewMinutes !== null
                  ? `${overview.avgTimeToReviewMinutes} min`
                  : '—'
              }
            />
            <StatCard
              label="Avg First Responder"
              value={
                overview.avgTimeToFirstResponderMinutes !== null
                  ? `${overview.avgTimeToFirstResponderMinutes} min`
                  : '—'
              }
            />
            <StatCard label="Last 30 Days" value={overview.counts.last30d} />
          </div>
        )}

        {/* SUPER MAP TAB */}
        {activeTab === 'map' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['all', 'All Incidents'],
                    ['active', 'Active / Responding'],
                    ['needs_verify', 'Resolved (Needs Verification)'],
                    ['verified', 'Verified & Removed'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMapFilter(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      mapFilter === key
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => loadAllForTab(token, 'map', admin.role)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh Map
              </button>
            </div>

            <AdminSuperMap
              reports={reports.filter((r) => {
                if (mapFilter === 'active') return r.status !== 'resolved' && !r.verifiedResolved;
                if (mapFilter === 'needs_verify')
                  return r.status === 'resolved' && !r.verifiedResolved;
                if (mapFilter === 'verified') return Boolean(r.verifiedResolved);
                return true;
              })}
              canWrite={canWrite}
              onInspect={(id) => openReportDetail(id)}
              onVerifyResolved={(id) => handleVerifyResolved(id)}
            />
          </div>
        )}

        {/* REPORTS TAB */}
        {activeTab === 'reports' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                >
                  <option value="">All Review Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="escalated">Escalated</option>
                </select>

                <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 px-2.5">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search description..."
                    className="bg-transparent px-2 py-1.5 text-xs text-white focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => loadAllForTab(token, 'reports', admin.role)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>

              <div className="flex items-center gap-2">
                {canWrite && selectedIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleBulk('approve')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      Approve ({selectedIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulk('reject')}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                    >
                      Reject ({selectedIds.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulk('flag')}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                    >
                      Flag ({selectedIds.length})
                    </button>
                  </>
                )}
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => downloadReportsCsv(token)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    {canWrite && <th className="p-3 w-8" />}
                    <th className="p-3">Priority</th>
                    <th className="p-3">Type / Severity</th>
                    <th className="p-3">Description</th>
                    <th className="p-3">Review</th>
                    <th className="p-3">Reporter</th>
                    <th className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {reports.map((r) => (
                    <tr key={r._id} className="hover:bg-slate-800/50">
                      {canWrite && (
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(r._id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, r._id]
                                  : prev.filter((id) => id !== r._id)
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="p-3 font-mono font-bold text-amber-400">{r.priorityScore}</td>
                      <td className="p-3">
                        <span className="font-semibold uppercase text-red-400">{r.type}</span>
                        <div className="text-[11px] text-slate-400">
                          {r.adminSeverity ? `Admin: ${r.adminSeverity}` : `Reporter: ${r.severity}`}
                        </div>
                      </td>
                      <td className="p-3 max-w-xs truncate text-slate-200">{r.description}</td>
                      <td className="p-3">
                        <span className="rounded bg-slate-800 px-2 py-0.5 uppercase text-[10px]">
                          {r.reviewStatus}
                        </span>
                      </td>
                      <td className="p-3 text-slate-300">
                        {r.reporter?.name ?? 'Unknown'}
                        {r.reporter?.phone && (
                          <div className="text-[11px] text-slate-500">{r.reporter.phone}</div>
                        )}
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => openReportDetail(r._id)}
                          className="rounded bg-sky-600/20 px-2.5 py-1 text-sky-300 hover:bg-sky-600/30"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                  {reports.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-400">
                        No reports match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 px-2.5">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, or phone..."
                  className="bg-transparent px-2 py-1.5 text-xs text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => loadAllForTab(token, 'users', admin.role)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
              >
                Search
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="p-3">Name</th>
                    <th className="p-3">Email</th>
                    <th className="p-3">Phone</th>
                    <th className="p-3">Trust</th>
                    <th className="p-3">Status</th>
                    {canWrite && <th className="p-3">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {users.map((u) => (
                    <tr key={u._id}>
                      <td className="p-3 font-medium text-white">{u.name}</td>
                      <td className="p-3 text-slate-300">{u.email}</td>
                      <td className="p-3 font-mono text-slate-400">{u.phone || '—'}</td>
                      <td className="p-3 font-mono">{u.trustScore}</td>
                      <td className="p-3">
                        {u.isBanned ? (
                          <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-300">
                            Banned
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                            Active
                          </span>
                        )}
                      </td>
                      {canWrite && (
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => handleToggleBan(u)}
                            className={`rounded px-2.5 py-1 text-xs font-semibold ${
                              u.isBanned
                                ? 'bg-emerald-600/20 text-emerald-300'
                                : 'bg-red-600/20 text-red-300'
                            }`}
                          >
                            {u.isBanned ? 'Unban' : 'Ban'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* AUDIT LOGS TAB (Superadmin) */}
        {activeTab === 'audit' && isSuperadmin && (
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="p-3">Timestamp</th>
                  <th className="p-3">Admin</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Target</th>
                  <th className="p-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {auditLogs.map((log) => (
                  <tr key={log._id}>
                    <td className="p-3 text-slate-400">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="p-3 text-white">{log.adminEmail || log.adminId}</td>
                    <td className="p-3 font-mono text-sky-300">{log.action}</td>
                    <td className="p-3 font-mono text-slate-300">
                      {log.targetType}:{log.targetId}
                    </td>
                    <td className="p-3 font-mono text-slate-400">{log.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* SETTINGS TAB (Superadmin) */}
        {activeTab === 'settings' && isSuperadmin && settings && (
          <form
            onSubmit={handleSaveSettings}
            className="max-w-lg space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
          >
            <h2 className="text-sm font-bold text-white">System Settings</h2>
            {(
              [
                ['notificationRadiusKm', 'Notification Radius (km)'],
                ['incidentExpiryHours', 'Incident Expiry (hours)'],
                ['confirmationsThreshold', 'Confirmations Threshold'],
                ['denialsThreshold', 'Denials Threshold'],
                ['shadowBanTrustThreshold', 'Shadow-Ban Trust Threshold'],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label className="mb-1 block text-xs text-slate-300">{label}</label>
                <input
                  type="number"
                  step="any"
                  value={settings[field]}
                  onChange={(e) =>
                    setSettings({ ...settings, [field]: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                />
              </div>
            ))}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500"
            >
              <Check className="h-4 w-4" />
              Save Settings
            </button>
          </form>
        )}
      </main>

      {/* REPORT DETAIL & REVIEW DRAWER */}
      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
          <div className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-slate-800 bg-slate-900 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Report Moderation</h2>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                <p className="font-bold uppercase text-red-400">
                  {detail.report.type} • Priority {detail.report.priorityScore}
                </p>
                <p className="mt-1 text-sm text-white">{detail.report.description}</p>
                <p className="mt-2 text-slate-400">
                  Reporter Severity: <span className="text-slate-200">{detail.report.severity}</span>{' '}
                  • Trust: <span className="text-slate-200">{detail.reporterSummary.trustScore}</span>{' '}
                  • Total/Rejected: {detail.reporterSummary.totalReports}/
                  {detail.reporterSummary.rejectedReports}
                </p>
                <p className="mt-1 text-slate-400">
                  Votes: +{detail.votes.confirmations} / -{detail.votes.denials} • Responders:{' '}
                  {detail.responders.length} • Nearby (&lt;200m): {detail.nearbySimilar.length}
                </p>
              </div>

              {canWrite && !detail.report.verifiedResolved && (
                <button
                  type="button"
                  onClick={() => handleVerifyResolved(detail.report._id)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Verify Resolved & Remove from Public Users
                </button>
              )}

              {detail.report.verifiedResolved && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-emerald-300">
                  Verified resolved and hidden from normal users.
                </div>
              )}

              {canWrite && (
                <form
                  onSubmit={handleReviewSubmit}
                  className="space-y-3 rounded-lg border border-slate-800 bg-slate-950 p-3"
                >
                  {reviewError && (
                    <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-red-300">
                      {reviewError}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-slate-300">Review Decision</label>
                    <select
                      value={reviewStatus}
                      onChange={(e) => setReviewStatus(e.target.value as ReviewStatus)}
                      className="w-full rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                    >
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                      <option value="escalated">Escalated</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-300">
                      Admin Severity Override (optional)
                    </label>
                    <select
                      value={adminSeverity}
                      onChange={(e) => setAdminSeverity(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                    >
                      <option value="">Keep Original ({detail.report.severity})</option>
                      <option value="minor">Minor</option>
                      <option value="major">Major</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-300">Flags</label>
                    <div className="flex flex-wrap gap-2">
                      {REPORT_FLAGS.map((flag) => (
                        <label key={flag} className="inline-flex items-center gap-1 text-slate-300">
                          <input
                            type="checkbox"
                            checked={reviewFlags.includes(flag)}
                            onChange={(e) =>
                              setReviewFlags((prev) =>
                                e.target.checked
                                  ? [...prev, flag]
                                  : prev.filter((f) => f !== flag)
                              )
                            }
                          />
                          {flag}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-slate-300">
                      Review Notes (required if rejecting or overriding severity)
                    </label>
                    <textarea
                      rows={3}
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-lg bg-red-600 py-2 font-semibold text-white hover:bg-red-500"
                  >
                    Save Review
                  </button>
                </form>
              )}

              <div>
                <h3 className="mb-1.5 font-semibold text-slate-300">
                  Audit History ({detail.auditHistory.length})
                </h3>
                <div className="space-y-1.5">
                  {detail.auditHistory.map((h) => (
                    <div key={h._id} className="rounded border border-slate-800 bg-slate-950 p-2">
                      <span className="font-mono text-sky-300">{h.action}</span> by{' '}
                      <span>{h.adminEmail || h.adminId}</span>
                      <div className="text-[11px] text-slate-500">
                        {new Date(h.timestamp).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string | number;
  highlight?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${highlight ? 'text-amber-400' : 'text-white'}`}>
        {value}
      </p>
    </div>
  );
}

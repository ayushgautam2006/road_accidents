import type { AdminSeverity, IncidentSeverity } from '../models/Incident.js';

export interface PriorityScoreInput {
  severity: IncidentSeverity;
  adminSeverity?: AdminSeverity | null;
  confirmations?: number;
  denials?: number;
  respondersCount?: number;
  reporterTrustScore?: number;
  hasPhoto?: boolean;
  createdAt: Date;
  now?: Date;
}

const SEVERITY_POINTS: Record<string, number> = {
  low: 10,
  minor: 15,
  medium: 22,
  major: 32,
  high: 35,
  critical: 48,
};

/**
 * Computes a 0-100 priority score for sorting the admin review queue.
 * adminSeverity overrides reporter severity when present.
 */
export function computePriorityScore(input: PriorityScoreInput): number {
  const effectiveSeverity = input.adminSeverity ?? input.severity;
  let score = SEVERITY_POINTS[effectiveSeverity] ?? 20;

  const confirmations = Math.max(0, input.confirmations ?? 0);
  const denials = Math.max(0, input.denials ?? 0);
  const respondersCount = Math.max(0, input.respondersCount ?? 0);
  const trustScore = Math.min(100, Math.max(0, input.reporterTrustScore ?? 50));

  // Community consensus (+3 per confirmation up to +18, -5 per denial up to -20)
  score += Math.min(18, confirmations * 3);
  score -= Math.min(20, denials * 5);

  // Active responders indicate real incident (+4 each up to +12)
  score += Math.min(12, respondersCount * 4);

  // Reporter trust contribution (0 to +12)
  score += Math.round((trustScore / 100) * 12);

  // Photo evidence (+8)
  if (input.hasPhoto) {
    score += 8;
  }

  // Freshness boost: newer reports get up to +10, decaying over 24 hours
  const nowMs = (input.now ?? new Date()).getTime();
  const ageHours = Math.max(0, (nowMs - input.createdAt.getTime()) / (1000 * 60 * 60));
  const freshness = Math.max(0, Math.round(10 * (1 - Math.min(ageHours, 24) / 24)));
  score += freshness;

  return Math.max(0, Math.min(100, Math.round(score)));
}

import { prisma } from '../lib/prisma.js';
import type { PlanTier } from '@qualcanvas/shared';
import { WHISPER_USD_PER_MINUTE } from './aiKeys.js';

/**
 * Built-in transcription minutes (qualcanvas-25).
 *
 * Strictly default-OFF: unless BOTH `BUILT_IN_TRANSCRIPTION_MINUTES_ENABLED=true`
 * AND `BUILT_IN_TRANSCRIPTION_OPENAI_API_KEY` are configured, built-in minutes
 * remain completely disabled and every transcription runs on a customer's own
 * OpenAI key (see utils/aiKeys.ts).
 *
 * Monthly allowances can be tuned without a deploy via
 * `BUILT_IN_TRANSCRIPTION_MINUTES_JSON`, e.g. `{"student":60,"solo":120,"pro":300,"team":600}`.
 */

export const BUILT_IN_TRANSCRIPTION_FLAG = 'BUILT_IN_TRANSCRIPTION_MINUTES_ENABLED' as const;
export const BUILT_IN_TRANSCRIPTION_KEY_ENV = 'BUILT_IN_TRANSCRIPTION_OPENAI_API_KEY' as const;
export const BUILT_IN_TRANSCRIPTION_LIMITS_ENV = 'BUILT_IN_TRANSCRIPTION_MINUTES_JSON' as const;
export const BUILT_IN_TRANSCRIPTION_FEATURE = 'transcribe-builtin' as const;

export const DEFAULT_BUILT_IN_MINUTES_BY_PLAN: Record<PlanTier, number> = {
  free: 0,
  student: 60,
  solo: 120,
  pro: 300,
  team: 600,
};

export interface BuiltInTranscriptionStatus {
  enabled: boolean;
  plan: string;
  limitMinutes: number;
  usedMinutes: number;
  remainingMinutes: number;
  estimatedMonthlyCapUsd: number;
}

export interface BuiltInTranscriptionResolution {
  apiKey: string | null;
  source: 'built-in' | null;
  status: BuiltInTranscriptionStatus;
  exhausted: boolean;
}

export function isBuiltInTranscriptionEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env[BUILT_IN_TRANSCRIPTION_FLAG] !== 'true') return false;
  const key = env[BUILT_IN_TRANSCRIPTION_KEY_ENV]?.trim();
  return Boolean(key && key.length > 0);
}

export function getBuiltInMinutesLimit(plan: string, env: Record<string, string | undefined> = process.env): number {
  const normalized = plan.toLowerCase().trim() as PlanTier;
  const fallback = DEFAULT_BUILT_IN_MINUTES_BY_PLAN[normalized] ?? 0;
  const rawOverrides = env[BUILT_IN_TRANSCRIPTION_LIMITS_ENV];
  if (!rawOverrides) return fallback;

  try {
    const parsed = JSON.parse(rawOverrides) as Record<string, unknown>;
    const candidate = parsed[normalized];
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      return Math.floor(candidate);
    }
  } catch {
    // Ignore malformed override JSON and keep safe defaults
  }
  return fallback;
}

function currentMonthStart(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}

export async function getBuiltInTranscriptionStatus(
  ownerUserId: string | null | undefined,
  plan: string,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<BuiltInTranscriptionStatus> {
  const enabled = isBuiltInTranscriptionEnabled(env);
  const limitMinutes = enabled ? getBuiltInMinutesLimit(plan, env) : 0;

  if (!enabled || !ownerUserId || limitMinutes <= 0) {
    return {
      enabled,
      plan,
      limitMinutes,
      usedMinutes: 0,
      remainingMinutes: 0,
      estimatedMonthlyCapUsd: Math.round(limitMinutes * WHISPER_USD_PER_MINUTE * 100) / 100,
    };
  }

  const agg = await prisma.aiUsage.aggregate({
    _sum: { durationSeconds: true },
    where: {
      userId: ownerUserId,
      feature: BUILT_IN_TRANSCRIPTION_FEATURE,
      createdAt: { gte: currentMonthStart(now) },
    },
  });

  const usedSeconds = agg._sum.durationSeconds ?? 0;
  const usedMinutes = Math.round((usedSeconds / 60) * 10) / 10;
  const remainingMinutes = Math.max(0, Math.round((limitMinutes - usedMinutes) * 10) / 10);

  return {
    enabled: true,
    plan,
    limitMinutes,
    usedMinutes,
    remainingMinutes,
    estimatedMonthlyCapUsd: Math.round(limitMinutes * WHISPER_USD_PER_MINUTE * 100) / 100,
  };
}

export async function resolveBuiltInTranscriptionFallback(
  ownerUserId: string | null | undefined,
  plan: string,
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): Promise<BuiltInTranscriptionResolution> {
  const status = await getBuiltInTranscriptionStatus(ownerUserId, plan, env, now);
  if (!status.enabled || status.limitMinutes <= 0) {
    return { apiKey: null, source: null, status, exhausted: false };
  }
  if (status.remainingMinutes <= 0) {
    return { apiKey: null, source: null, status, exhausted: true };
  }

  const apiKey = env[BUILT_IN_TRANSCRIPTION_KEY_ENV]?.trim() ?? null;
  if (!apiKey) {
    return { apiKey: null, source: null, status, exhausted: false };
  }

  return {
    apiKey,
    source: 'built-in',
    status,
    exhausted: false,
  };
}

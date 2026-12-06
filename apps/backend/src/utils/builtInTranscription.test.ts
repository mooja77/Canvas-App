import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    aiUsage: { aggregate: vi.fn() },
  },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));

import {
  BUILT_IN_TRANSCRIPTION_FEATURE,
  BUILT_IN_TRANSCRIPTION_FLAG,
  BUILT_IN_TRANSCRIPTION_KEY_ENV,
  BUILT_IN_TRANSCRIPTION_LIMITS_ENV,
  DEFAULT_BUILT_IN_MINUTES_BY_PLAN,
  getBuiltInMinutesLimit,
  getBuiltInTranscriptionStatus,
  isBuiltInTranscriptionEnabled,
  resolveBuiltInTranscriptionFallback,
} from './builtInTranscription.js';

describe('builtInTranscription (qualcanvas-25)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.aiUsage.aggregate.mockResolvedValue({ _sum: { durationSeconds: 0 } });
  });

  it('defaults to OFF even when an API key is present', () => {
    expect(isBuiltInTranscriptionEnabled({})).toBe(false);
    expect(
      isBuiltInTranscriptionEnabled({
        [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
      }),
    ).toBe(false);
    expect(
      isBuiltInTranscriptionEnabled({
        [BUILT_IN_TRANSCRIPTION_FLAG]: 'false',
        [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
      }),
    ).toBe(false);
  });

  it('fails closed when flag is true but key is missing or blank', () => {
    expect(isBuiltInTranscriptionEnabled({ [BUILT_IN_TRANSCRIPTION_FLAG]: 'true' })).toBe(false);
    expect(
      isBuiltInTranscriptionEnabled({
        [BUILT_IN_TRANSCRIPTION_FLAG]: 'true',
        [BUILT_IN_TRANSCRIPTION_KEY_ENV]: '   ',
      }),
    ).toBe(false);
  });

  it('enables only when flag is true and key is non-empty', () => {
    expect(
      isBuiltInTranscriptionEnabled({
        [BUILT_IN_TRANSCRIPTION_FLAG]: 'true',
        [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
      }),
    ).toBe(true);
  });

  it('returns default monthly minute limits per plan and supports JSON overrides', () => {
    expect(getBuiltInMinutesLimit('free', {})).toBe(DEFAULT_BUILT_IN_MINUTES_BY_PLAN.free);
    expect(getBuiltInMinutesLimit('student', {})).toBe(60);
    expect(getBuiltInMinutesLimit('solo', {})).toBe(120);
    expect(getBuiltInMinutesLimit('pro', {})).toBe(300);
    expect(getBuiltInMinutesLimit('team', {})).toBe(600);
    expect(getBuiltInMinutesLimit('unknown', {})).toBe(0);

    const customEnv = {
      [BUILT_IN_TRANSCRIPTION_LIMITS_ENV]: JSON.stringify({ free: 15, pro: 450, solo: -10 }),
    };
    expect(getBuiltInMinutesLimit('free', customEnv)).toBe(15);
    expect(getBuiltInMinutesLimit('pro', customEnv)).toBe(450);
    expect(getBuiltInMinutesLimit('solo', customEnv)).toBe(120); // negative rejected -> fallback
  });

  it('ignores malformed override JSON safely', () => {
    expect(
      getBuiltInMinutesLimit('pro', {
        [BUILT_IN_TRANSCRIPTION_LIMITS_ENV]: '{bad-json',
      }),
    ).toBe(300);
  });

  it('returns null apiKey and does not query DB when disabled', async () => {
    const res = await resolveBuiltInTranscriptionFallback('user-1', 'pro', {});
    expect(res.apiKey).toBeNull();
    expect(res.source).toBeNull();
    expect(res.exhausted).toBe(false);
    expect(res.status.enabled).toBe(false);
    expect(mockPrisma.aiUsage.aggregate).not.toHaveBeenCalled();
  });

  it('resolves built-in key with accurate remaining minutes when enabled and under quota', async () => {
    mockPrisma.aiUsage.aggregate.mockResolvedValue({ _sum: { durationSeconds: 2700 } }); // 45 min
    const env = {
      [BUILT_IN_TRANSCRIPTION_FLAG]: 'true',
      [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
    };

    const res = await resolveBuiltInTranscriptionFallback('user-1', 'solo', env, new Date('2026-12-05T12:00:00Z'));
    expect(res.apiKey).toBe('sk-built-in-test');
    expect(res.source).toBe('built-in');
    expect(res.exhausted).toBe(false);
    expect(res.status).toEqual({
      enabled: true,
      plan: 'solo',
      limitMinutes: 120,
      usedMinutes: 45,
      remainingMinutes: 75,
      estimatedMonthlyCapUsd: 0.72,
    });
    expect(mockPrisma.aiUsage.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          feature: BUILT_IN_TRANSCRIPTION_FEATURE,
        }),
      }),
    );
  });

  it('blocks built-in fallback once monthly minutes are exhausted', async () => {
    mockPrisma.aiUsage.aggregate.mockResolvedValue({ _sum: { durationSeconds: 7200 } }); // 120 min
    const env = {
      [BUILT_IN_TRANSCRIPTION_FLAG]: 'true',
      [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
    };

    const res = await resolveBuiltInTranscriptionFallback('user-1', 'solo', env);
    expect(res.apiKey).toBeNull();
    expect(res.source).toBeNull();
    expect(res.exhausted).toBe(true);
    expect(res.status.remainingMinutes).toBe(0);
  });

  it('keeps free plan at 0 built-in minutes by default even when flag is ON', async () => {
    const env = {
      [BUILT_IN_TRANSCRIPTION_FLAG]: 'true',
      [BUILT_IN_TRANSCRIPTION_KEY_ENV]: 'sk-built-in-test',
    };

    const status = await getBuiltInTranscriptionStatus('user-1', 'free', env);
    expect(status.enabled).toBe(true);
    expect(status.limitMinutes).toBe(0);
    expect(status.remainingMinutes).toBe(0);
    expect(mockPrisma.aiUsage.aggregate).not.toHaveBeenCalled();
  });
});

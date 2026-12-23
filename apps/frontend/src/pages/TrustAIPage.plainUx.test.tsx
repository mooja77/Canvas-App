import { describe, it, expect, afterEach, vi } from 'vitest';
import { isTrustAiPlainUxEnabled } from './TrustAIPage';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('TrustAIPage plain UX switch', () => {
  it('defaults OFF when VITE_TRUST_AI_PLAIN_UX is unset', () => {
    expect(isTrustAiPlainUxEnabled()).toBe(false);
  });

  it('enables only when VITE_TRUST_AI_PLAIN_UX is true', () => {
    vi.stubEnv('VITE_TRUST_AI_PLAIN_UX', 'true');
    expect(isTrustAiPlainUxEnabled()).toBe(true);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_TRUST_AI_PLAIN_UX', '1');
    expect(isTrustAiPlainUxEnabled()).toBe(false);
  });
});

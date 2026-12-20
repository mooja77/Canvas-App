import { describe, it, expect, afterEach, vi } from 'vitest';
import { isRepositoryPlainUxEnabled } from './RepositoryPage';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('RepositoryPage plain UX switch', () => {
  it('defaults OFF when VITE_REPOSITORY_PLAIN_UX is unset', () => {
    expect(isRepositoryPlainUxEnabled()).toBe(false);
  });

  it('enables only when VITE_REPOSITORY_PLAIN_UX is true', () => {
    vi.stubEnv('VITE_REPOSITORY_PLAIN_UX', 'true');
    expect(isRepositoryPlainUxEnabled()).toBe(true);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_REPOSITORY_PLAIN_UX', '1');
    expect(isRepositoryPlainUxEnabled()).toBe(false);
  });
});

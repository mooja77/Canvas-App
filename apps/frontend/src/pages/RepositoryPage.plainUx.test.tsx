import { describe, it, expect, afterEach, vi } from 'vitest';
import { isRepositoryPlainUxEnabled, repositoryWords } from './RepositoryPage';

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

  it('uses "collection" for every label when ON and keeps "repository" when OFF', () => {
    expect(repositoryWords(true)).toEqual({
      one: 'collection',
      One: 'Collection',
      many: 'collections',
      Many: 'Collections',
    });
    expect(repositoryWords(false)).toEqual({
      one: 'repository',
      One: 'Repository',
      many: 'repositories',
      Many: 'Repositories',
    });
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isQcWalkFixEnabled } from '../utils/qcWalkFix';

const REPO_ROOT = resolve(process.cwd(), '../..');

describe('VITE_QC_WALK_FIX_ENABLED', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults OFF when unset, empty, or non-true', () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', '');
    expect(isQcWalkFixEnabled()).toBe(false);

    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'false');
    expect(isQcWalkFixEnabled()).toBe(false);

    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', '1');
    expect(isQcWalkFixEnabled()).toBe(false);
  });

  it('enables only when strictly "true"', () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'true');
    expect(isQcWalkFixEnabled()).toBe(true);
  });

  it('is declared in both Dockerfile and deploy-frontend.yml', () => {
    const dockerfile = readFileSync(resolve(REPO_ROOT, 'Dockerfile'), 'utf8');
    const deployWorkflow = readFileSync(resolve(REPO_ROOT, '.github/workflows/deploy-frontend.yml'), 'utf8');

    expect(dockerfile).toContain('ARG VITE_QC_WALK_FIX_ENABLED=""');
    expect(dockerfile).toContain('ENV VITE_QC_WALK_FIX_ENABLED=${VITE_QC_WALK_FIX_ENABLED}');
    expect(deployWorkflow).toContain('VITE_QC_WALK_FIX_ENABLED: ${{ vars.VITE_QC_WALK_FIX_ENABLED }}');
  });

  it('keeps common redirect targets non-looping in App.tsx', () => {
    const appSrc = readFileSync(resolve(REPO_ROOT, 'apps/frontend/src/App.tsx'), 'utf8');
    for (const alias of ['/signin', '/sign-in', '/sign-up', '/help', '/contact', '/Support', '/features', '/app', '/dashboard', '/billing', '/settings']) {
      expect(appSrc).toContain(`path="${alias}"`);
    }
  });
});

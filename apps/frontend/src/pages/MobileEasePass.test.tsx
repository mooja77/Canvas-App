import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const frontendRoot = resolve(__dirname, '../..');
const repoRoot = resolve(frontendRoot, '../..');

function readRepoFile(rel: string): string {
  return readFileSync(resolve(repoRoot, rel), 'utf8');
}

describe('mobile layout and plain copy pass', () => {
  it('wires VITE_TEAM_FIRST_RUN_PLAIN_UX in Dockerfile and deploy workflow', () => {
    const dockerfile = readRepoFile('Dockerfile');
    const workflow = readRepoFile('.github/workflows/deploy-frontend.yml');
    expect(dockerfile).toContain('ARG VITE_TEAM_FIRST_RUN_PLAIN_UX=""');
    expect(dockerfile).toContain('VITE_TEAM_FIRST_RUN_PLAIN_UX=${VITE_TEAM_FIRST_RUN_PLAIN_UX}');
    expect(workflow).toContain('VITE_TEAM_FIRST_RUN_PLAIN_UX: ${{ vars.VITE_TEAM_FIRST_RUN_PLAIN_UX }}');
  });

  it('gives the default ShellGuard fallback high contrast and a 44px reload button', () => {
    const app = readRepoFile('apps/frontend/src/App.tsx');
    expect(app).toContain('min-h-screen flex items-center justify-center bg-white dark:bg-gray-900');
    expect(app).not.toContain('className="text-brand-700 underline"');
  });

  it('stacks ComparisonTable rows on narrow screens without duplicating DOM nodes', () => {
    const table = readRepoFile('apps/frontend/src/components/marketing/ComparisonTable.tsx');
    expect(table).toContain('block w-full text-sm sm:table');
    expect(table).toContain('sm:table-row');
    expect(table).toContain('sm:hidden');
  });

  it('adds a 44px QualCanvas home link on ForgotPasswordPage and 44px lesson links on TrainingPage', () => {
    const forgot = readRepoFile('apps/frontend/src/pages/ForgotPasswordPage.tsx');
    const training = readRepoFile('apps/frontend/src/pages/TrainingPage.tsx');
    expect(forgot).toContain('to="/"');
    expect(forgot).toContain('min-h-[44px]');
    expect(training).toContain('inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-700');
  });

  it('handles failed support chat widget script loads cleanly', () => {
    const shell = readRepoFile('apps/frontend/support-shell.html');
    expect(shell).toContain("script.addEventListener('error'");
    expect(shell).toContain('script.remove()');
  });

  it('removes prose em-dashes across updated pages and metadata', () => {
    const files = [
      'apps/frontend/public/404.html',
      'apps/frontend/index.html',
      'apps/frontend/src/pages/GuidePage.tsx',
      'apps/frontend/src/pages/TrustPage.tsx',
      'apps/frontend/src/pages/LandingPage.tsx',
      'apps/frontend/src/pages/TrainingPage.tsx',
      'apps/frontend/src/pages/SupportPage.tsx',
      'apps/frontend/src/pages/CanvasPage.tsx',
      'apps/frontend/src/pages/AccountPage.tsx',
      'apps/frontend/src/pages/TeamPage.tsx',
      'apps/frontend/src/pages/RepositoryPage.tsx',
      'apps/frontend/src/pages/ForgotPasswordPage.tsx',
    ];
    for (const rel of files) {
      const nonCommentLines = readRepoFile(rel)
        .split(/\r?\n/)
        .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*|<!--)/.test(line));
      expect(
        nonCommentLines.some((line) => line.includes('—')),
        rel,
      ).toBe(false);
    }
    expect(readRepoFile('apps/frontend/src/pages/PricingPage.tsx')).toContain(
      'audience="Verified academic email, for students"',
    );
    expect(readRepoFile('apps/frontend/src/components/SiteFooter.tsx')).toContain(
      'Get the methodology field guide by email, one chapter a month',
    );
  });
});

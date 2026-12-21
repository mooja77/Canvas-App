import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const METHODOLOGY_INDEX = path.resolve(__dirname, '../pages/MethodologyIndexPage.tsx');

const ORG_ID = 'https://jmsdevlab.com/#organization';
const EXPECTED_ALLOWED_BOTS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
  'DuckAssistBot',
];
const EXPECTED_BLOCKED_BOTS = [
  'CCBot',
  'Bytespider',
  'Amazonbot',
  'meta-externalagent',
  'CloudflareBrowserRenderingCrawler',
];
const REQUIRED_PRIVATE_DISALLOWS = [
  '/canvas',
  '/account',
  '/admin',
  '/api/',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
];

function extractJsonLdBlocks(html: string): unknown[] {
  const matches = [...html.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/gi)];
  const parsed: unknown[] = [];
  for (const m of matches) {
    const data = JSON.parse(m[1]);
    if (Array.isArray(data)) parsed.push(...data);
    else parsed.push(data);
  }
  return parsed;
}

describe('SEO-APPLY-1219 public surfaces', () => {
  it('robots.txt explicitly allows AI search crawlers with repeated Disallow lines and blocks bulk scrapers', () => {
    const robots = readFileSync(path.join(PUBLIC_DIR, 'robots.txt'), 'utf8');
    expect(robots).toContain('Sitemap: https://qualcanvas.com/sitemap.xml');
    expect(robots).not.toContain('82%');

    const groups = robots
      .split(/\r?\n\s*\r?\n/)
      .map((block) => block.trim())
      .filter((block) => /^User-agent:/im.test(block));

    for (const bot of EXPECTED_ALLOWED_BOTS) {
      const group = groups.find((g) => new RegExp(`^User-agent:\\s*${bot}$`, 'm').test(g));
      expect(group, `missing User-agent group for ${bot}`).toBeDefined();
      expect(group).toMatch(/^Allow:\s*\/$/m);
      for (const dis of REQUIRED_PRIVATE_DISALLOWS) {
        expect(group, `${bot} missing Disallow: ${dis}`).toContain(`Disallow: ${dis}`);
      }
    }

    for (const bot of EXPECTED_BLOCKED_BOTS) {
      const group = groups.find((g) => new RegExp(`^User-agent:\\s*${bot}$`, 'm').test(g));
      expect(group, `missing blocked group for ${bot}`).toBeDefined();
      expect(group).toMatch(/^Disallow:\s*\/$/m);
    }
  });

  it('integrations.html fixes retired 301 links and has complete OG/JSON-LD metadata', () => {
    const html = readFileSync(path.join(PUBLIC_DIR, 'integrations.html'), 'utf8');
    expect(html).not.toContain('href="/features"');
    expect(html).not.toContain('href="/use-cases/research-teams"');
    expect(html).not.toContain('href="/use-cases/ux-research"');
    expect(html).toContain('href="/guide"');
    expect(html).toContain('href="/for-teams"');
    expect(html).toContain('property="og:image" content="https://qualcanvas.com/og-image.png"');
    expect(html).toContain('property="og:image:width" content="2400"');
    expect(html).toContain('property="og:image:height" content="1260"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');

    const blocks = extractJsonLdBlocks(html) as Array<Record<string, unknown>>;
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    expect(blocks.some((b) => b['@type'] === 'BreadcrumbList')).toBe(true);
    const webPage = blocks.find((b) => b['@type'] === 'WebPage');
    expect(webPage?.inLanguage).toBe('en');
    expect(JSON.stringify(webPage)).toContain(ORG_ID);
  });

  it.each(['free-qualitative-coding-software.html', 'nvivo-alternatives.html', 'qualitative-coding-guide.html'])(
    '%s has valid JSON-LD with canonical org @id, BreadcrumbList, inLanguage and OG image dimensions',
    (filename) => {
      const html = readFileSync(path.join(PUBLIC_DIR, filename), 'utf8');
      expect(html).toContain('rel="canonical"');
      expect(html).toContain('property="og:image:width" content="2400"');
      expect(html).toContain('property="og:image:height" content="1260"');
      expect(html).toContain('property="og:image:alt"');
      expect(html).toContain('property="og:locale" content="en_US"');

      const blocks = extractJsonLdBlocks(html) as Array<Record<string, unknown>>;
      expect(blocks.some((b) => b['@type'] === 'BreadcrumbList')).toBe(true);
      expect(blocks.some((b) => b['@type'] === 'FAQPage')).toBe(true);
      const main = blocks.find((b) => b['@type'] === 'WebPage' || b['@type'] === 'TechArticle');
      expect(main?.inLanguage).toBe('en');
      expect(JSON.stringify(main)).toContain(ORG_ID);
    },
  );

  it('qualitative-coding-guide.html covers thematic analysis, grounded theory and interview coding without AI tells or disclaimers', () => {
    const html = readFileSync(path.join(PUBLIC_DIR, 'qualitative-coding-guide.html'), 'utf8');
    expect(html).toContain('Thematic analysis');
    expect(html).toContain('Grounded theory');
    expect(html).toContain('interview coding');
    expect(html).toContain('REFI-QDA (.qdpx)');
    expect(html).toContain('Boolean query builder');
    expect(html).not.toMatch(
      /not an offer|subject to contract|for information only|still to be supplied|to be confirmed/i,
    );
    expect(html).not.toMatch(/it's not .+?, it's /i);
    expect(html).not.toMatch(/—/);
  });

  it('MethodologyIndexPage gates the /qualitative-coding-guide link behind default-OFF VITE_ENABLE_CODING_GUIDE', () => {
    const source = readFileSync(METHODOLOGY_INDEX, 'utf8');
    expect(source).toContain("import.meta.env.VITE_ENABLE_CODING_GUIDE === 'true'");
    expect(source).toContain('{showCodingGuide && (');
    expect(source).toContain('href="/qualitative-coding-guide"');
  });
});

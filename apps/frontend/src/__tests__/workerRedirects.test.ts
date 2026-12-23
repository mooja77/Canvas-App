import { describe, expect, it } from 'vitest';
// @ts-expect-error Cloudflare Pages worker module has no .d.ts
import worker from '../../public/_worker.js';

const mockEnv = {
  ASSETS: {
    async fetch() {
      return new Response('asset', { status: 200 });
    },
  },
};

describe('Cloudflare Pages _worker.js short-URL redirects', () => {
  it('keeps the full query string on /signup and /register and sets mode=register', async () => {
    for (const path of ['/signup', '/register']) {
      const res = await worker.fetch(
        new Request(`https://qualcanvas.com${path}?ref=test&utm_source=newsletter`),
        mockEnv,
      );
      expect(res.status).toBe(301);
      const loc = new URL(res.headers.get('location')!);
      expect(loc.pathname).toBe('/login');
      expect(loc.searchParams.get('ref')).toBe('test');
      expect(loc.searchParams.get('utm_source')).toBe('newsletter');
      expect(loc.searchParams.get('mode')).toBe('register');
    }
  });

  it('drops the query string on /help and /contact -> /support', async () => {
    for (const path of ['/help', '/contact']) {
      const res = await worker.fetch(
        new Request(`https://qualcanvas.com${path}?ref=test`),
        mockEnv,
      );
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('https://qualcanvas.com/support');
    }
  });
});

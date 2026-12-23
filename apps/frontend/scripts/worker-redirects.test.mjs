import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../public/_worker.js';

const mockEnv = {
  ASSETS: {
    async fetch() {
      return new Response('asset', { status: 200 });
    },
  },
};

test('/signup and /register keep the full query string and add mode=register', async () => {
  for (const path of ['/signup', '/signup/', '/register', '/register/']) {
    const res = await worker.fetch(
      new Request(`https://qualcanvas.com${path}?ref=test&utm_source=email`),
      mockEnv,
    );
    assert.equal(res.status, 301);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.pathname, '/login');
    assert.equal(loc.searchParams.get('ref'), 'test');
    assert.equal(loc.searchParams.get('utm_source'), 'email');
    assert.equal(loc.searchParams.get('mode'), 'register');
  }
});

test('/help and /contact redirect to /support and drop the query string', async () => {
  for (const path of ['/help', '/help/', '/contact', '/contact/']) {
    const res = await worker.fetch(
      new Request(`https://qualcanvas.com${path}?ref=test&utm_source=email`),
      mockEnv,
    );
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), 'https://qualcanvas.com/support');
  }
});

test('non-redirect paths still fall through to ASSETS', async () => {
  const res = await worker.fetch(new Request('https://qualcanvas.com/pricing?ref=test'), mockEnv);
  assert.equal(res.status, 200);
});

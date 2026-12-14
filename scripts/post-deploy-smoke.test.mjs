import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  fetchWithRetry,
  checkMarketingPrerender,
  checkNoindexPrerender,
  checkPublicResourcesAndRouting,
} from './post-deploy-smoke.mjs';

function makeResponse(status, body = '', headers = {}) {
  const res = new Response(body, { status, headers });
  return res;
}

test('fetchWithRetry retries transient 500 and logs HTTP status and cf-ray header', async () => {
  let calls = 0;
  let cancelled = false;
  const logs = [];
  const retried = [];

  const fetchImpl = async () => {
    calls++;
    if (calls === 1) {
      return {
        status: 500,
        ok: false,
        headers: new Headers({ 'cf-ray': '9a1b2c3d4e5f-DUB' }),
        body: {
          cancel: async () => {
            cancelled = true;
          },
        },
      };
    }
    return makeResponse(200, 'ok');
  };

  const res = await fetchWithRetry('https://qualcanvas.com/cookies', {}, {
    maxAttempts: 3,
    baseDelayMs: 1,
    fetchImpl,
    log: (msg) => logs.push(msg),
    onRetry: (info) => retried.push(info),
  });

  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.equal(cancelled, true);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /status 500/);
  assert.match(logs[0], /cf-ray 9a1b2c3d4e5f-DUB/);
  assert.deepEqual(retried, [
    { url: 'https://qualcanvas.com/cookies', attempt: 1, status: 500, cfRay: '9a1b2c3d4e5f-DUB' },
  ]);
});

test('fetchWithRetry logs cf-ray none when header is absent and returns persistent 500 on final attempt', async () => {
  let calls = 0;
  const logs = [];

  const fetchImpl = async () => {
    calls++;
    return makeResponse(502, 'bad gateway');
  };

  const res = await fetchWithRetry('https://qualcanvas.com/cookies', {}, {
    maxAttempts: 3,
    baseDelayMs: 1,
    fetchImpl,
    log: (msg) => logs.push(msg),
  });

  assert.equal(res.status, 502);
  assert.equal(calls, 3);
  assert.equal(logs.length, 2);
  assert.match(logs[0], /status 502/);
  assert.match(logs[0], /cf-ray none/);
  assert.match(logs[1], /attempt 2\/2/);
});

test('fetchWithRetry returns 4xx immediately without retrying', async () => {
  let calls = 0;
  const logs = [];
  const retried = [];

  const fetchImpl = async () => {
    calls++;
    return makeResponse(404, 'not found');
  };

  const res = await fetchWithRetry('https://qualcanvas.com/this-route-must-not-exist-smoke', {}, {
    maxAttempts: 3,
    baseDelayMs: 1,
    fetchImpl,
    log: (msg) => logs.push(msg),
    onRetry: (info) => retried.push(info),
  });

  assert.equal(res.status, 404);
  assert.equal(calls, 1);
  assert.equal(logs.length, 0);
  assert.equal(retried.length, 0);
});

test('fetchWithRetry retries transient network error and succeeds on next attempt', async () => {
  let calls = 0;
  const logs = [];
  const retried = [];

  const fetchImpl = async () => {
    calls++;
    if (calls === 1) {
      throw new TypeError('fetch failed');
    }
    return makeResponse(200, 'ok');
  };

  const res = await fetchWithRetry('https://qualcanvas.com/pricing', {}, {
    maxAttempts: 3,
    baseDelayMs: 1,
    fetchImpl,
    log: (msg) => logs.push(msg),
    onRetry: (info) => retried.push(info),
  });

  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /status network error/);
  assert.match(logs[0], /cf-ray none/);
  assert.equal(retried.length, 1);
  assert.equal(retried[0].status, 'network error');
  assert.equal(retried[0].cfRay, 'none');
});

test('fetchWithRetry throws after persistent network errors across all attempts', async () => {
  let calls = 0;
  const logs = [];

  const fetchImpl = async () => {
    calls++;
    throw new TypeError('socket hang up');
  };

  await assert.rejects(
    () =>
      fetchWithRetry('https://qualcanvas.com/pricing', {}, {
        maxAttempts: 3,
        baseDelayMs: 1,
        fetchImpl,
        log: (msg) => logs.push(msg),
      }),
    /socket hang up/,
  );

  assert.equal(calls, 3);
  assert.equal(logs.length, 2);
});

test('fetchWithRetry passes a fresh AbortSignal.timeout per attempt and recovers after a hung request', async () => {
  assert.equal(DEFAULT_FETCH_TIMEOUT_MS, 15000);
  const seenSignals = [];
  const logs = [];
  let calls = 0;

  const fetchImpl = async (_url, opts) => {
    calls++;
    assert.ok(opts.signal instanceof AbortSignal, 'expected AbortSignal on fetch options');
    assert.equal(opts.signal.aborted, false, 'each attempt must receive a fresh non-aborted signal');
    seenSignals.push(opts.signal);

    if (calls === 1) {
      return await new Promise((_resolve, reject) => {
        const keepAlive = setTimeout(() => {}, 5000);
        opts.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(keepAlive);
            reject(opts.signal.reason);
          },
          { once: true },
        );
      });
    }
    return makeResponse(200, 'ok');
  };

  const res = await fetchWithRetry('https://qualcanvas.com/cookies', {}, {
    maxAttempts: 3,
    baseDelayMs: 1,
    timeoutMs: 25,
    fetchImpl,
    log: (msg) => logs.push(msg),
  });

  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.equal(seenSignals.length, 2);
  assert.notEqual(seenSignals[0], seenSignals[1]);
  assert.equal(seenSignals[0].aborted, true);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /status timeout/);
  assert.match(logs[0], /cf-ray none/);
});

test('checkMarketingPrerender records retried routes in the JSON result', async () => {
  let cookieAttempts = 0;
  let pricingAttempts = 0;

  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/cookies' && cookieAttempts++ === 0) {
      return makeResponse(500, 'error', { 'cf-ray': '8f1234-DUB' });
    }
    if (pathname === '/pricing' && pricingAttempts++ === 0) {
      return makeResponse(503, 'unavailable');
    }
    const html = `<html><head><title>QualCanvas — ${pathname}</title><link rel="canonical" href="https://qualcanvas.com${pathname}"></head></html>`;
    return makeResponse(200, html);
  };

  const result = await checkMarketingPrerender('https://qualcanvas.com', {
    baseDelayMs: 1,
    fetchImpl,
    log: () => {},
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.retried, ['/pricing (503)', '/cookies (500, cf-ray 8f1234-DUB)']);
});

test('checkNoindexPrerender records retried routes in the JSON result', async () => {
  let loginAttempts = 0;

  const fetchImpl = async () => {
    if (loginAttempts++ === 0) {
      return makeResponse(500, 'error', { 'cf-ray': '7e9999-LHR' });
    }
    const html =
      '<html><head><title>Sign in — QualCanvas</title><link rel="canonical" href="https://qualcanvas.com/login"><meta name="robots" content="noindex, nofollow"></head></html>';
    return makeResponse(200, html);
  };

  const result = await checkNoindexPrerender('https://qualcanvas.com', {
    baseDelayMs: 1,
    fetchImpl,
    log: () => {},
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.retried, ['/login (500, cf-ray 7e9999-LHR)']);
});

test('checkPublicResourcesAndRouting records retried routes in the JSON result', async () => {
  let llmsAttempts = 0;

  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/llms.txt') {
      if (llmsAttempts++ === 0) {
        return makeResponse(502, 'bad gateway', { 'cf-ray': '5c1111-DUB' });
      }
      return makeResponse(200, '# QualCanvas\nSummary');
    }
    if (pathname === '/favicon.ico') {
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'image/x-icon' },
      });
    }
    if (pathname === '/.well-known/security.txt') {
      return makeResponse(200, 'Contact: mailto:security@qualcanvas.com\n');
    }
    if (pathname === '/sitemap.xml') {
      return makeResponse(200, '<urlset><url><loc>https://qualcanvas.com/</loc></url></urlset>');
    }
    if (pathname === '/canvas/smoke-test-id') {
      return makeResponse(200, '<html></html>');
    }
    if (pathname === '/this-route-must-not-exist-smoke') {
      return makeResponse(404, 'Not found');
    }
    return makeResponse(404, 'Unexpected');
  };

  const result = await checkPublicResourcesAndRouting('https://qualcanvas.com', {
    baseDelayMs: 1,
    fetchImpl,
    log: () => {},
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.retried, ['/llms.txt (502, cf-ray 5c1111-DUB)']);
});

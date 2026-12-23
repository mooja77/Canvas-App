import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import * as Sentry from '@sentry/node';
import { initSentry } from './sentry.js';
import { scrubSentryEvent } from './sentry-scrub.js';

// Runs the real SDK with this app's real options. Only the transport is swapped, so the test reads
// exactly what would have gone to Sentry.
const sent = vi.hoisted((): string[] => []);
vi.mock('@sentry/node', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/node')>();
  return {
    ...actual,
    init: (options: Parameters<typeof actual.init>[0]) =>
      actual.init({
        ...options,
        release: 'release-1',
        tracesSampleRate: 1,
        transport: (transportOptions) =>
          actual.createTransport(transportOptions, async (request) => {
            sent.push(request.body.toString());
            return { statusCode: 200 };
          }),
      }),
  };
});

const FAKE = 'FAKEVALUE';
const RANDOM_LINK = 'FAKEVALUEx7Qk2mZp9Lr4Tn8Wv';
const FAKE_JWT = `eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoxfQ.${FAKE}`;
const FAKE_JOB = JSON.stringify({ secret: `${FAKE}-signing`, body: JSON.stringify({ access_token: `${FAKE}-inner` }) });
const secretHeaders: Record<string, string> = {
  Authorization: `Bearer ${FAKE}-authorization`,
  'X-API-Key': `${FAKE}-api-key`,
  'x-ADMIN-key': `${FAKE}-admin-key`,
  'x-csrf-token': `${FAKE}-csrf`,
  'X-Shopify-Access-Token': `${FAKE}-shopify-token`,
  'X-Shopify-Hmac-Sha256': `${FAKE}-shopify-hmac`,
  'stripe-signature': `${FAKE}-stripe`,
  Cookie: `sid=${FAKE}-cookie; theme=${FAKE}-cookie-two`,
  Referer: `https://app.example/reset?token=${FAKE}-referer`,
};
const query = ['token', 'code', 'hmac', 'signature', 'id_token', 'session', 'state', 'password']
  .map((name) => `${name}=${FAKE}-${name}`)
  .join('&')
  .concat(`&email=${FAKE}%40example.com&to=${FAKE}@example.com&next=%2Fsso%3Femail%3D${FAKE}%2540example.com`);

interface Payload {
  type?: string;
  transaction?: string;
  release?: string;
  request?: { url?: string; headers?: Record<string, string>; data?: unknown; cookies?: unknown };
  exception?: { values?: Array<{ stacktrace?: { frames?: unknown[] } }> };
  extra?: Record<string, unknown>;
  contexts?: Record<string, { [name: string]: unknown; data?: Record<string, unknown> } | undefined>;
  spans?: Array<{ op?: string; description?: string; data?: Record<string, unknown> }>;
}

// An envelope is one header line, then a header line and a payload line for each item.
function payloads(): Payload[] {
  return sent.flatMap((envelope) => {
    const lines = envelope.split('\n').slice(1).filter(Boolean);
    return lines.filter((_line, index) => index % 2 === 1).map((line) => JSON.parse(line) as Payload);
  });
}
const events = () => payloads().filter((p) => p.exception);
const traces = () => payloads().filter((p) => p.type === 'transaction');

// What the SDK records for a database or Redis call.
function databaseCall(system: string, statement: string) {
  const attributes = { 'db.system': system, 'db.query.text': statement };
  Sentry.startSpan({ name: statement, op: 'db', attributes }, () => undefined);
}

describe('what leaves for Sentry', () => {
  let server: Server;

  beforeAll(async () => {
    process.env.SENTRY_DSN = 'https://public@o1.ingest.sentry.io/1';
    initSentry();

    const app = express();
    app.use(express.json());
    app.post(
      ['/api/auth/login', '/api/newsletter/unsubscribe/:token', '/api/canvas/shared/:code', '/api/files/:id'],
      (req, res) => {
        Sentry.addBreadcrumb({
          message: `Called ${req.originalUrl}`,
          data: { url: req.originalUrl, headers: { ...req.headers } },
        });
        Sentry.withScope((scope) => {
          scope.setContext('response', { status_code: 500 });
          scope.setExtras({
            route: `${req.method} ${req.originalUrl}`,
            apiKey: `${FAKE}-extra`,
            job: FAKE_JOB,
            attempt: 2,
          });
          Sentry.captureException(new Error('Database unavailable'));
        });
        databaseCall('redis', `get session:${FAKE_JWT}`);
        databaseCall('postgresql', `SELECT id FROM users WHERE email = '${FAKE}@example.com' AND shop = $1`);
        databaseCall('mongodb', JSON.stringify({ email: `${FAKE}@example.com` }));
        const key = `${FAKE}-cache-key`;
        Sentry.startSpan({ name: key, op: 'cache.get', attributes: { 'cache.key': [key] } }, () => undefined);
        Sentry.startSpan(
          { name: 'chat', op: 'gen_ai.chat', attributes: { 'gen_ai.request.messages': `${FAKE}-prompt` } },
          () => undefined,
        );
        res.json({ ok: true });
      },
    );
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    for (const path of [
      '/api/auth/login',
      '/api/newsletter/unsubscribe/FAKEVALUE',
      '/api/canvas/shared/FAKEVALUE',
      `/api/files/${RANDOM_LINK}`,
    ]) {
      await fetch(`${base}${path}?${query}&page=3`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-request-id': 'keep-me', ...secretHeaders },
        body: JSON.stringify({ email: `${FAKE}@example.com`, password: `${FAKE}-body` }),
      });
    }
    // A background job runs outside any request, so its command is a trace of its own.
    databaseCall('redis', `zrem jobs ${FAKE_JOB}`);

    // The SDK closes a trace shortly after the answer is sent.
    for (let i = 0; i < 100 && traces().length < 5; i += 1) {
      await Sentry.flush(100);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Sentry.close(0);
    delete process.env.SENTRY_DSN;
  });

  it('sends no secret, cookie, private link or body', () => {
    expect(events()).toHaveLength(4);
    expect(traces()).toHaveLength(5);
    for (const payload of [...events(), ...traces()]) {
      expect(JSON.stringify({ ...payload, exception: undefined })).not.toContain(FAKE);
      expect(JSON.stringify({ ...payload, exception: undefined })).not.toContain('eyJ');
      expect(payload.request?.data).toBeUndefined();
      expect(payload.request?.cookies).toBeUndefined();
    }
  });

  it('keeps the route, status, release and stack', () => {
    const [event] = events();
    const requestTrace = traces().find((trace) => trace.contexts?.trace?.op === 'http.server');
    expect(event.release).toBe('release-1');
    expect(event.contexts?.response?.status_code).toBe(500);
    expect(event.exception?.values?.[0]?.stacktrace?.frames?.length).toBeGreaterThan(0);
    expect(event.extra?.attempt).toBe(2);
    expect(event.request?.url).toContain('page=3');
    expect(event.request?.url).toContain('/api/auth/login');
    expect(event.request?.headers?.['x-request-id']).toBe('keep-me');
    expect(requestTrace?.transaction).toContain('POST');
    expect(requestTrace?.contexts?.trace?.data).toBeDefined();
  });

  it('keeps the command and the table of a database call', () => {
    const statements = traces().flatMap((trace) => (trace.spans ?? []).map((span) => span.data?.['db.query.text']));
    expect(statements).toContain('get');
    expect(statements).toContain('SELECT id FROM users WHERE email = ? AND shop = $1');
    expect(traces().map((trace) => trace.contexts?.trace?.data?.['db.query.text'])).toContain('zrem');
  });

  it('masks every address that opens something without signing in', () => {
    // The shape most of these links have. It is also the shape of ordinary record ids, which stay.
    const PRIVATE_ID = '3f2b1c9e-7a41-4c22-8d33-9b56789abcde';
    const SIGNATURE = '0123456789abcdef0123456789abcdef';
    const links = [
      `/api/email/unsubscribe/${PRIVATE_ID}`,
      `/api/email/newsletter/confirm/${PRIVATE_ID}`,
      `/api/email/newsletter/unsubscribe/${PRIVATE_ID}`,
      `/api/canvas/shared/${PRIVATE_ID}`,
      `/api/v1/canvas/shared/${PRIVATE_ID}`,
      `/api/canvas/clone/${PRIVATE_ID}`,
      `/reset-password?token=${PRIVATE_ID}`,
      `/verify-email?token=${PRIVATE_ID}`,
    ];
    for (const link of links) {
      const address = `https://app.example${link}${link.includes('?') ? '&' : '?'}page=3&ref=${SIGNATURE}`;
      const cleaned = JSON.stringify(
        scrubSentryEvent({
          type: 'transaction',
          transaction: `GET ${link}`,
          request: { url: address, headers: { Referer: address } },
          breadcrumbs: [{ message: `Called ${link}`, data: { url: address } }],
          spans: [{ op: 'http.client', description: `GET ${link}`, data: { 'http.url': address } }],
        }),
      );
      expect([link, cleaned.includes(PRIVATE_ID)]).toEqual([link, false]);
      expect(cleaned).not.toContain(SIGNATURE);
      expect(cleaned).toContain('page=3');
    }
  });
});

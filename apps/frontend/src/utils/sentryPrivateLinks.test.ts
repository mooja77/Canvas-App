import { afterEach, describe, expect, it, vi } from 'vitest';

const { init } = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('@sentry/react', () => ({
  init,
  browserTracingIntegration: vi.fn(),
  captureException: vi.fn(),
  getClient: () => undefined,
}));

// The shape most of these links have. It is also the shape of ordinary record ids, which stay.
const PRIVATE_ID = '3f2b1c9e-7a41-4c22-8d33-9b56789abcde';

async function hooks() {
  const { startSentry, stopSentry } = await import('./sentryLoader');
  startSentry();
  await vi.waitFor(() => expect(init).toHaveBeenCalled());
  stopSentry();
  const { beforeSend, beforeSendTransaction } = init.mock.calls[0][0];
  return [beforeSend, beforeSendTransaction];
}

const event = (link: string) => ({
  transaction: link,
  request: { url: `https://app.example${link}`, headers: { Referer: `https://app.example${link}` } },
  breadcrumbs: [
    { category: 'navigation', data: { from: '/', to: link } },
    { category: 'xhr', data: { url: link } },
  ],
  contexts: { trace: { op: 'pageload', data: { 'url.full': `https://app.example${link}` } } },
  spans: [{ op: 'http.client', description: `GET ${link}`, data: { 'http.url': link } }],
});

describe('private links in the browser', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it.each([
    `/api/canvas/shared/${PRIVATE_ID}`,
    `/api/canvas/clone/${PRIVATE_ID}`,
    `/api/email/newsletter/confirm/${PRIVATE_ID}`,
    `/api/email/unsubscribe/${PRIVATE_ID}`,
    `/reset-password?token=${PRIVATE_ID}`,
    `/verify-email?token=${PRIVATE_ID}`,
    // A signed token in three parts, under a name nobody listed.
    `/account?assertion=eyJheader.eyJpayload.${PRIVATE_ID}`,
    '/login?email=3f2b1c9e-7a41-4c22-8d33-9b56789abcde%40example.com',
  ])('masks %s in errors and traces', async (link) => {
    for (const hook of await hooks()) expect(JSON.stringify(hook(event(link), {}))).not.toContain(PRIVATE_ID);
  });

  it('keeps ordinary pages and record ids', async () => {
    const link = `/canvas/${PRIVATE_ID}?page=3`;
    for (const hook of await hooks()) expect(hook(event(link), {})).toEqual(event(link));
  });
});

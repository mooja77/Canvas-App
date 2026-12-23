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
  const { beforeSend, beforeSendTransaction, beforeSendSpan } = init.mock.calls[0][0];
  return [beforeSend, beforeSendTransaction, beforeSendSpan];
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

  it.each([
    'div#share > button.small[aria-label="Remove coder Mary Murphy"]',
    'td.cell[title="She said "no"] and Mary Murphy left"] > span.text',
    'li[title="Mary Murphy"] > button[aria-label="Open"][type="button"]',
    'p[title="Interview with Mary Murphy',
    'img[alt="Mary Murphy"]',
    'input.field[type="text"][name="Mary Murphy"]',
  ])('takes the label out of a clicked element: %s', async (element) => {
    for (const hook of await hooks()) {
      const cleaned = JSON.stringify(
        hook(
          {
            op: 'ui.interaction.click',
            description: element,
            data: { 'lcp.element': element },
            breadcrumbs: [{ category: 'ui.click', message: element }],
            spans: [{ op: 'ui.action.click', description: element, data: {} }],
          },
          {},
        ),
      );
      expect(cleaned).not.toMatch(/Mary|Murphy|said/);
      expect(cleaned).toContain(element.split(/[.#[]/)[0]);
      expect(cleaned).toContain('[label]');
    }
  });

  it('keeps the element of a click without a label', async () => {
    const click = { breadcrumbs: [{ category: 'ui.click', message: 'div#share > button.small[type="button"]' }] };
    for (const hook of await hooks()) expect(hook(click, {})).toEqual(click);
  });

  it('keeps ordinary pages and record ids', async () => {
    const link = `/canvas/${PRIVATE_ID}?page=3`;
    for (const hook of await hooks()) expect(hook(event(link), {})).toEqual(event(link));
  });
});

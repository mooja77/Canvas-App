import { describe, expect, it, vi } from 'vitest';
import { createSentryLoader, type SentrySdkLike } from './sentryLoader';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createErrorEvent(details: {
  error?: unknown;
  message?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
}): Event {
  const event = new Event('error');
  Object.defineProperties(event, {
    error: { value: details.error },
    message: { value: details.message ?? '' },
    filename: { value: details.filename ?? '' },
    lineno: { value: details.lineno ?? 0 },
    colno: { value: details.colno ?? 0 },
  });
  return event;
}

function createRejectionEvent(reason: unknown): Event {
  const event = new Event('unhandledrejection');
  Object.defineProperty(event, 'reason', { value: reason });
  return event;
}

function createMockSdk() {
  const close = vi.fn(() => Promise.resolve(true));
  const captureException = vi.fn();
  const sdk: SentrySdkLike = {
    captureException,
    getClient: vi.fn(() => ({ close })),
  };
  return { sdk, captureException, close };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('createSentryLoader', () => {
  it('captures startup global errors and rejections once after init and removes listeners', async () => {
    const target = new EventTarget();
    const deferred = createDeferred<SentrySdkLike>();
    const { sdk, captureException } = createMockSdk();
    const initSdk = vi.fn();

    const loader = createSentryLoader({
      loadSdk: vi.fn(() => deferred.promise),
      initSdk,
      target,
    });

    loader.start();

    const startupError = new Error('Storage read failed during boot');
    const rejectionError = new Error('Boot fetch rejected');

    target.dispatchEvent(
      createErrorEvent({
        error: startupError,
        message: 'Uncaught Error: Storage read failed during boot',
        filename: 'https://qualcanvas.com/assets/main.js',
        lineno: 92,
        colno: 14,
      }),
    );
    target.dispatchEvent(createRejectionEvent(rejectionError));

    expect(initSdk).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();

    deferred.resolve(sdk);
    await flushMicrotasks();

    expect(initSdk).toHaveBeenCalledTimes(1);
    expect(initSdk).toHaveBeenCalledWith(sdk);
    expect(captureException).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenNthCalledWith(1, startupError, {
      contexts: {
        globalError: {
          mechanism: 'onerror',
          message: 'Uncaught Error: Storage read failed during boot',
          filename: 'https://qualcanvas.com/assets/main.js',
          lineno: 92,
          colno: 14,
        },
      },
    });
    expect(captureException).toHaveBeenNthCalledWith(2, rejectionError, {
      contexts: {
        globalError: {
          mechanism: 'onunhandledrejection',
        },
      },
    });

    // Temporary listeners must be removed once the SDK is initialized so
    // post-init global events are handled only by Sentry's own GlobalHandlers.
    target.dispatchEvent(createErrorEvent({ error: new Error('Post-init global error') }));
    target.dispatchEvent(createRejectionEvent(new Error('Post-init rejection')));
    expect(captureException).toHaveBeenCalledTimes(2);
  });

  it('preserves React ErrorBoundary componentStack context both before and after SDK init', async () => {
    const target = new EventTarget();
    const deferred = createDeferred<SentrySdkLike>();
    const { sdk, captureException } = createMockSdk();

    const loader = createSentryLoader({
      loadSdk: vi.fn(() => deferred.promise),
      initSdk: vi.fn(),
      target,
    });

    loader.start();

    const earlyBoundaryError = new Error('Early render crash');
    const earlyStack = '\n    at PricingPage\n    at ErrorBoundary';
    loader.captureError(earlyBoundaryError, {
      contexts: { react: { componentStack: earlyStack } },
    });

    deferred.resolve(sdk);
    await flushMicrotasks();

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(earlyBoundaryError, {
      contexts: { react: { componentStack: earlyStack } },
    });

    const liveBoundaryError = new Error('Post-init render crash');
    const liveStack = '\n    at CodingCanvas\n    at ErrorBoundary';
    loader.captureError(liveBoundaryError, {
      contexts: { react: { componentStack: liveStack } },
    });

    expect(captureException).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenNthCalledWith(2, liveBoundaryError, {
      contexts: { react: { componentStack: liveStack } },
    });
  });

  it('clears queued errors, detaches listeners, and skips init when consent is withdrawn during loading', async () => {
    const target = new EventTarget();
    const deferred = createDeferred<SentrySdkLike>();
    const { sdk, captureException } = createMockSdk();
    const initSdk = vi.fn();

    const loader = createSentryLoader({
      loadSdk: vi.fn(() => deferred.promise),
      initSdk,
      target,
    });

    loader.start();

    target.dispatchEvent(createErrorEvent({ error: new Error('Before withdrawal') }));
    target.dispatchEvent(createRejectionEvent(new Error('Rejection before withdrawal')));
    loader.captureError(new Error('Boundary before withdrawal'), {
      contexts: { react: { componentStack: '\n    at App' } },
    });

    loader.stop();

    // Events emitted after withdrawal must not be captured either.
    target.dispatchEvent(createErrorEvent({ error: new Error('After withdrawal') }));

    deferred.resolve(sdk);
    await flushMicrotasks();

    expect(initSdk).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();

    // Re-accepting consent later initializes cleanly without replaying cleared data.
    loader.start();
    expect(initSdk).toHaveBeenCalledTimes(1);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('retries chunk load after failure and flushes queued consented reports once', async () => {
    const target = new EventTarget();
    const firstLoad = createDeferred<SentrySdkLike>();
    const secondLoad = createDeferred<SentrySdkLike>();
    const { sdk, captureException } = createMockSdk();
    const initSdk = vi.fn();
    const loadSdk = vi
      .fn<() => Promise<SentrySdkLike>>()
      .mockReturnValueOnce(firstLoad.promise)
      .mockReturnValueOnce(secondLoad.promise);

    const loader = createSentryLoader({
      loadSdk,
      initSdk,
      target,
    });

    loader.start();

    const firstError = new Error('Startup error during offline chunk load');
    target.dispatchEvent(createErrorEvent({ error: firstError, message: firstError.message }));

    firstLoad.reject(new Error('ChunkLoadError'));
    await flushMicrotasks();

    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(initSdk).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();

    // A later consented boundary error triggers a retry and drains both reports.
    const retryError = new Error('Boundary error after reconnect');
    loader.captureError(retryError, {
      contexts: { react: { componentStack: '\n    at RetryBoundary' } },
    });

    expect(loadSdk).toHaveBeenCalledTimes(2);

    secondLoad.resolve(sdk);
    await flushMicrotasks();

    expect(initSdk).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenNthCalledWith(1, firstError, {
      contexts: {
        globalError: {
          mechanism: 'onerror',
          message: 'Startup error during offline chunk load',
          lineno: 0,
          colno: 0,
        },
      },
    });
    expect(captureException).toHaveBeenNthCalledWith(2, retryError, {
      contexts: { react: { componentStack: '\n    at RetryBoundary' } },
    });
  });

  it('ignores captureError when consent has not been granted', () => {
    const loadSdk = vi.fn<() => Promise<SentrySdkLike>>();
    const loader = createSentryLoader({
      loadSdk,
      initSdk: vi.fn(),
      target: new EventTarget(),
    });

    loader.captureError(new Error('Should not load Sentry'));
    expect(loadSdk).not.toHaveBeenCalled();
  });
});

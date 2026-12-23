import { hidePrivateLinks } from './sentryPrivateLinks';

export type SentryModule = typeof import('@sentry/react');

export interface SentryClientLike {
  close(timeout?: number): PromiseLike<boolean> | void;
}

export interface SentryCaptureContext {
  contexts?: Record<string, Record<string, unknown>>;
  extra?: Record<string, unknown>;
}

export interface SentrySdkLike {
  captureException(exception: unknown, captureContext?: SentryCaptureContext): unknown;
  getClient(): SentryClientLike | undefined;
}

export interface SentryEventTarget {
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
}

interface QueuedSentryReport {
  error: unknown;
  context?: SentryCaptureContext;
}

export interface SentryLoaderOptions<TSdk extends SentrySdkLike> {
  loadSdk: () => Promise<TSdk>;
  initSdk: (sdk: TSdk) => void;
  target?: SentryEventTarget;
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
  maxRetryAttempts?: number;
}

export interface SentryLoader {
  start(): void;
  stop(): void;
  captureError(error: unknown, context?: SentryCaptureContext): void;
}

const DEFAULT_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;
const DEFAULT_MAX_RETRY_ATTEMPTS = 5;

export function createSentryLoader<TSdk extends SentrySdkLike>({
  loadSdk,
  initSdk,
  target = typeof window !== 'undefined' ? window : undefined,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  maxRetryDelayMs = DEFAULT_MAX_RETRY_DELAY_MS,
  maxRetryAttempts = DEFAULT_MAX_RETRY_ATTEMPTS,
}: SentryLoaderOptions<TSdk>): SentryLoader {
  let wanted = false;
  let initialized = false;
  let listenersAttached = false;
  let reconnectListenerAttached = false;
  let sentryModule: TSdk | null = null;
  let loadPromise: Promise<void> | null = null;
  let retryTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let retryAttempt = 0;
  const queue: QueuedSentryReport[] = [];

  const enqueue = (error: unknown, context?: SentryCaptureContext) => {
    queue.push({ error, context });
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      globalThis.clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const onOnline: EventListener = () => {
    if (!wanted || initialized) return;
    clearRetryTimer();
    retryAttempt = 0;
    ensureLoaded();
  };

  const attachReconnectListener = () => {
    if (reconnectListenerAttached || !target) return;
    target.addEventListener('online', onOnline);
    reconnectListenerAttached = true;
  };

  const detachReconnectListener = () => {
    if (!reconnectListenerAttached || !target) return;
    target.removeEventListener('online', onOnline);
    reconnectListenerAttached = false;
  };

  const scheduleRetry = () => {
    if (!wanted || initialized) return;
    attachReconnectListener();
    if (retryTimer !== null || retryAttempt >= maxRetryAttempts) return;
    const delay = Math.min(retryDelayMs * 2 ** retryAttempt, maxRetryDelayMs);
    retryAttempt += 1;
    retryTimer = globalThis.setTimeout(() => {
      retryTimer = null;
      if (!wanted || initialized) return;
      ensureLoaded();
    }, delay);
  };

  const onGlobalError: EventListener = (event) => {
    const errorEvent = event as ErrorEvent;
    const error =
      errorEvent.error !== undefined && errorEvent.error !== null
        ? errorEvent.error
        : new Error(errorEvent.message || 'Uncaught error');
    const details: Record<string, unknown> = { mechanism: 'onerror' };
    if (errorEvent.message) details.message = errorEvent.message;
    if (errorEvent.filename) details.filename = errorEvent.filename;
    if (typeof errorEvent.lineno === 'number') details.lineno = errorEvent.lineno;
    if (typeof errorEvent.colno === 'number') details.colno = errorEvent.colno;
    captureError(error, { contexts: { globalError: details } });
  };

  const onUnhandledRejection: EventListener = (event) => {
    const rejectionEvent = event as PromiseRejectionEvent;
    const error =
      rejectionEvent.reason !== undefined && rejectionEvent.reason !== null
        ? rejectionEvent.reason
        : new Error('Unhandled promise rejection');
    captureError(error, {
      contexts: { globalError: { mechanism: 'onunhandledrejection' } },
    });
  };

  const attachTemporaryListeners = () => {
    if (listenersAttached || !target) return;
    target.addEventListener('error', onGlobalError);
    target.addEventListener('unhandledrejection', onUnhandledRejection);
    listenersAttached = true;
  };

  const detachTemporaryListeners = () => {
    if (!listenersAttached || !target) return;
    target.removeEventListener('error', onGlobalError);
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
    listenersAttached = false;
  };

  const drainQueue = () => {
    if (!wanted || !initialized || !sentryModule || queue.length === 0) return;
    const pending = queue.splice(0, queue.length);
    for (const item of pending) {
      if (!wanted || !initialized) break;
      sentryModule.captureException(item.error, item.context);
    }
  };

  const activateSdk = (sdk: TSdk) => {
    if (!wanted || initialized) return;
    try {
      initSdk(sdk);
    } catch {
      return;
    }
    initialized = true;
    retryAttempt = 0;
    clearRetryTimer();
    detachReconnectListener();
    detachTemporaryListeners();
    drainQueue();
  };

  const ensureLoaded = () => {
    if (!wanted || initialized) return;
    if (sentryModule) {
      activateSdk(sentryModule);
      return;
    }
    if (loadPromise) return;
    clearRetryTimer();
    const currentLoad = loadSdk()
      .then((sdk) => {
        if (loadPromise === currentLoad) loadPromise = null;
        sentryModule = sdk;
        activateSdk(sdk);
      })
      .catch(() => {
        if (loadPromise === currentLoad) loadPromise = null;
        // Chunk load failed (e.g. offline); keep temporary listeners and queued
        // reports while consented and retry on reconnect or bounded backoff.
        scheduleRetry();
      });
    loadPromise = currentLoad;
  };

  const start = () => {
    wanted = true;
    retryAttempt = 0;
    if (!initialized) {
      attachTemporaryListeners();
    }
    ensureLoaded();
  };

  const stop = () => {
    wanted = false;
    initialized = false;
    retryAttempt = 0;
    clearRetryTimer();
    detachReconnectListener();
    detachTemporaryListeners();
    queue.length = 0;
    void sentryModule?.getClient()?.close(0);
  };

  const captureError = (error: unknown, context?: SentryCaptureContext) => {
    if (!wanted) return;
    if (initialized && sentryModule) {
      sentryModule.captureException(error, context);
      return;
    }
    enqueue(error, context);
    attachTemporaryListeners();
    ensureLoaded();
  };

  return { start, stop, captureError };
}

// Initialize Sentry error tracking in production.
// NOTE: Session Replay is intentionally NOT enabled. This app renders
// participant transcript content, which can be special-category data under
// GDPR; recording DOM sessions (even masked) is a consent decision we don't
// make by default. Revisit behind explicit opt-in. We capture errors +
// lightweight performance traces only, and never default PII.
// It starts only after the visitor accepts optional analytics (stored choice on
// this or a later visit, or the accept event from /cookie-consent.js).
const appSentryLoader = createSentryLoader<SentryModule>({
  loadSdk: () => import('@sentry/react'),
  initSdk: (Sentry) => {
    Sentry.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      environment: 'production',
      // Tag every event with the deployed commit so errors map to a release
      // (passed from CI as github.sha). Falls back to undefined if unset.
      release: import.meta.env.VITE_GIT_SHA || undefined,
      sendDefaultPii: false,
      beforeSend: (event) => hidePrivateLinks(event),
      beforeSendTransaction: (event) => hidePrivateLinks(event),
      // The timing of a click is sent on its own and never reaches the hook above.
      beforeSendSpan: (span) => hidePrivateLinks(span),
      integrations: [Sentry.browserTracingIntegration()],
      // Sample performance traces lightly; all errors are still captured.
      tracesSampleRate: 0.1,
      // Filter out well-known benign browser noise so the issue stream stays
      // signal-rich (these are not actionable application errors).
      ignoreErrors: [
        'ResizeObserver loop limit exceeded',
        'ResizeObserver loop completed with undelivered notifications.',
        'Non-Error promise rejection captured',
      ],
    });
  },
});

export function startSentry(): void {
  appSentryLoader.start();
}

// Reject or Withdraw while the page is open closes the client at once, for
// signed-in and anonymous visitors alike; Accept starts it again.
export function stopSentry(): void {
  appSentryLoader.stop();
}

export function reportSentryError(error: unknown, context?: SentryCaptureContext): void {
  appSentryLoader.captureError(error, context);
}

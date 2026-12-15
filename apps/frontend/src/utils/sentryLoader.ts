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
  maxQueuedReports?: number;
}

export interface SentryLoader {
  start(): void;
  stop(): void;
  captureError(error: unknown, context?: SentryCaptureContext): void;
}

const DEFAULT_MAX_QUEUED_REPORTS = 50;

export function createSentryLoader<TSdk extends SentrySdkLike>({
  loadSdk,
  initSdk,
  target = typeof window !== 'undefined' ? window : undefined,
  maxQueuedReports = DEFAULT_MAX_QUEUED_REPORTS,
}: SentryLoaderOptions<TSdk>): SentryLoader {
  let wanted = false;
  let initialized = false;
  let listenersAttached = false;
  let sentryModule: TSdk | null = null;
  let loadPromise: Promise<void> | null = null;
  const queue: QueuedSentryReport[] = [];

  const enqueue = (error: unknown, context?: SentryCaptureContext) => {
    if (queue.length >= maxQueuedReports) {
      queue.shift();
    }
    queue.push({ error, context });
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
    const currentLoad = loadSdk()
      .then((sdk) => {
        if (loadPromise === currentLoad) loadPromise = null;
        sentryModule = sdk;
        activateSdk(sdk);
      })
      .catch(() => {
        if (loadPromise === currentLoad) loadPromise = null;
        // Chunk load failed (e.g. offline); keep temporary listeners and queued
        // reports while consented so a later consented report or start() retries.
      });
    loadPromise = currentLoad;
  };

  const start = () => {
    wanted = true;
    if (!initialized) {
      attachTemporaryListeners();
    }
    ensureLoaded();
  };

  const stop = () => {
    wanted = false;
    initialized = false;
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

import * as Sentry from '@sentry/browser';

const SENSITIVE_QUERY_KEYS = new Set([
  'mt',
  'token',
  'auth',
  'code',
  'key',
  'secret',
  'reference',
  'trxref',
  'idtoken',
  'access_token',
]);

export function getPublicSentryDsn(): string | null {
  const raw = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!raw || raw === 'MY_SENTRY_DSN' || !raw.startsWith('https://')) {
    return null;
  }
  return raw;
}

export function isSentryConfigured(): boolean {
  return Boolean(getPublicSentryDsn());
}

export function scrubSensitiveText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk_(?:live|test)_[A-Za-z0-9]+)\b/g, '[REDACTED_KEY]')
    .replace(/\b(AIza[0-9A-Za-z_-]{20,})\b/g, '[REDACTED_KEY]');
}

export function scrubSensitiveUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    const isRelative = rawUrl.startsWith('/');
    const parsed = new URL(rawUrl, 'https://frameledger.local');
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return isRelative
      ? `${parsed.pathname}${parsed.search}${parsed.hash}`
      : parsed.toString();
  } catch {
    return scrubSensitiveText(rawUrl);
  }
}

export function shouldCaptureClientError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';

  if (!message) return true;

  const lower = message.toLowerCase();
  if (
    lower.includes('resizeobserver loop') ||
    lower.includes('the play() request was interrupted') ||
    lower.includes('aborterror')
  ) {
    return false;
  }
  return true;
}

export function sanitizeSentryEvent<T extends Record<string, unknown>>(event: T): T {
  const cloned = { ...event } as Record<string, unknown>;

  if (cloned.request && typeof cloned.request === 'object') {
    const req = { ...(cloned.request as Record<string, unknown>) };
    if (typeof req.url === 'string') {
      req.url = scrubSensitiveUrl(req.url);
    }
    if (req.headers && typeof req.headers === 'object') {
      const safeHeaders: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(req.headers as Record<string, unknown>)) {
        const lower = k.toLowerCase();
        safeHeaders[k] =
          lower === 'authorization' || lower === 'cookie' || lower === 'set-cookie'
            ? '[REDACTED]'
            : v;
      }
      req.headers = safeHeaders;
    }
    if (typeof req.query_string === 'string') {
      req.query_string = scrubSensitiveText(req.query_string);
    }
    cloned.request = req;
  }

  if (cloned.exception && typeof cloned.exception === 'object') {
    const exc = cloned.exception as { values?: Array<Record<string, unknown>> };
    if (Array.isArray(exc.values)) {
      cloned.exception = {
        ...exc,
        values: exc.values.map((item) => ({
          ...item,
          value: typeof item.value === 'string' ? scrubSensitiveText(item.value) : item.value,
        })),
      };
    }
  }

  if (Array.isArray(cloned.breadcrumbs)) {
    cloned.breadcrumbs = cloned.breadcrumbs.map((crumb) => {
      if (!crumb || typeof crumb !== 'object') return crumb;
      const c = { ...(crumb as Record<string, unknown>) };
      if (typeof c.message === 'string') {
        c.message = scrubSensitiveText(c.message);
      }
      if (c.data && typeof c.data === 'object') {
        const d = { ...(c.data as Record<string, unknown>) };
        if (typeof d.url === 'string') d.url = scrubSensitiveUrl(d.url);
        if (typeof d.to === 'string') d.to = scrubSensitiveUrl(d.to);
        if (typeof d.from === 'string') d.from = scrubSensitiveUrl(d.from);
        c.data = d;
      }
      return c;
    });
  }

  return cloned as T;
}

const globalForSentry = globalThis as unknown as {
  __frameledgerSentryInitialized?: boolean;
};

export function initSentryClient(): boolean {
  if (typeof window === 'undefined') return false;
  if (globalForSentry.__frameledgerSentryInitialized) return true;

  const dsn = getPublicSentryDsn();
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment:
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
      process.env.NODE_ENV ||
      'production',
    sendDefaultPii: false,
    tracesSampleRate: 0.15,
    maxBreadcrumbs: 30,
    ignoreErrors: [
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
      'Non-Error promise rejection captured',
    ],
    beforeSend(event) {
      return sanitizeSentryEvent(event as unknown as Record<string, unknown>) as unknown as Sentry.ErrorEvent;
    },
    beforeBreadcrumb(breadcrumb) {
      const data = breadcrumb.data ? { ...breadcrumb.data } : undefined;
      if (data) {
        if (typeof data.url === 'string') data.url = scrubSensitiveUrl(data.url);
        if (typeof data.to === 'string') data.to = scrubSensitiveUrl(data.to);
        if (typeof data.from === 'string') data.from = scrubSensitiveUrl(data.from);
      }
      return {
        ...breadcrumb,
        message: breadcrumb.message ? scrubSensitiveText(breadcrumb.message) : breadcrumb.message,
        data,
      };
    },
  });

  globalForSentry.__frameledgerSentryInitialized = true;
  return true;
}

export function setClientErrorTrackingUser(
  user: { id: string; role?: string; planId?: string } | null
): void {
  if (typeof window === 'undefined' || !globalForSentry.__frameledgerSentryInitialized) return;
  if (!user) {
    Sentry.setUser(null);
    return;
  }
  Sentry.setUser({ id: user.id });
  if (user.planId) Sentry.setTag('plan', user.planId);
  if (user.role) Sentry.setTag('role', user.role);
}

export function captureClientException(
  error: unknown,
  context?: Record<string, string | number | boolean | undefined>
): void {
  if (!shouldCaptureClientError(error)) return;

  const normalizedError =
    error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Unknown runtime error');

  if (typeof window !== 'undefined' && globalForSentry.__frameledgerSentryInitialized) {
    Sentry.withScope((scope) => {
      if (context) {
        for (const [key, val] of Object.entries(context)) {
          if (val !== undefined) {
            scope.setExtra(key, typeof val === 'string' ? scrubSensitiveText(val) : val);
          }
        }
      }
      Sentry.captureException(normalizedError);
    });
  } else if (process.env.NODE_ENV !== 'production') {
    console.error('[FrameLedger Client Monitor]', scrubSensitiveText(normalizedError.message), context);
  }
}

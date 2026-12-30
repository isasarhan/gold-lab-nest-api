// Must be imported before anything else in main.ts so Sentry can instrument Nest, Express and Mongo.
import * as Sentry from '@sentry/nestjs';
import type { ErrorEvent } from '@sentry/nestjs';
import { redact } from './common/logging/redact';

// ConfigModule loads the env file later, during bootstrap; Sentry needs the DSN now.
try {
  process.loadEnvFile?.(`.env.${process.env.NODE_ENV || 'development'}.local`);
} catch {
  // No env file (e.g. production with real env vars).
}

const STRIP_HEADERS = ['authorization', 'cookie', 'set-cookie'];

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (STRIP_HEADERS.includes(key.toLowerCase())) delete event.request.headers[key];
      }
    }
    delete event.request.cookies;
    if (event.request.data) event.request.data = redact(event.request.data);
  }
  if (event.extra) event.extra = redact(event.extra);
  return event;
}

const isProd = process.env.NODE_ENV === 'production';

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE,
    tracesSampleRate: isProd ? 0.1 : 1.0,
    // User = id + role only (set by SentryTransport); no auto-collected IPs, cookies or bodies.
    // The redacted request body is attached by AllExceptionsFilter instead.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { deny: STRIP_HEADERS }, response: false },
      httpBodies: [],
    },
    beforeSend: scrubEvent,
  });
}

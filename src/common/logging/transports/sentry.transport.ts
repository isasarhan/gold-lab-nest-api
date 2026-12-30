import * as Sentry from '@sentry/nestjs';
import { LogEntry, LogLevel, LogTransport, LogUser } from '../log.types';

const BREADCRUMB_LEVEL: Record<LogLevel, Sentry.SeverityLevel> = {
  debug: 'debug',
  info: 'info',
  warn: 'warning',
  error: 'error',
};

/**
 * Sends reportable errors to Sentry (tagged with request id, module, route and user) and keeps
 * info/warn logs as breadcrumbs, so each event carries what happened earlier in the request.
 */
export class SentryTransport implements LogTransport {
  readonly name = 'sentry';
  readonly minLevel: LogLevel = 'info';

  log(entry: LogEntry) {
    // The error itself becomes the event; no need to repeat it as a breadcrumb.
    if (entry.error && entry.level === 'error') return;
    Sentry.addBreadcrumb({
      category: entry.context.module ?? 'log',
      level: BREADCRUMB_LEVEL[entry.level],
      message: entry.message,
      data: entry.extra,
    });
  }

  captureException(error: unknown, entry: LogEntry) {
    const { context } = entry;
    Sentry.withScope((scope) => {
      if (context.requestId) scope.setTag('requestId', context.requestId);
      if (context.module) scope.setTag('module', context.module);
      if (context.route) scope.setTag('route', context.route);
      if (context.userId) scope.setUser({ id: context.userId, role: context.userRole });
      scope.setContext('log', { message: entry.message, ...entry.extra });
      Sentry.captureException(error);
    });
  }

  setUser(user: LogUser | null) {
    Sentry.setUser(user ? { id: user.id, role: user.role } : null);
  }

  async flush(timeoutMs?: number) {
    await Sentry.flush(timeoutMs);
  }
}

import { LoggerService } from '@nestjs/common';
import { LOG_LEVEL_WEIGHT, LogContext, LogEntry, LogLevel, LogTransport, LogUser } from './log.types';
import { getContext } from './request-context';
import { redact } from './redact';
import { isReportable, serializeError } from './serialize-error';

export interface AppLoggerOptions {
  level: LogLevel;
  env: string;
  release?: string;
  transports: LogTransport[];
}

/** State shared by a root logger and all of its children. */
interface LoggerState {
  options: AppLoggerOptions;
  failedTransports: Set<string>;
}

const STACK_LINE = /\n\s+at /;

/**
 * Application logger. Use `error(message, error, extra)` / `warn(message, extra)` in app code.
 * It also implements Nest's LoggerService, so `app.useLogger(...)` routes Nest's own logs
 * (and every `new Logger(Context)` instance) through the same transports.
 */
export class AppLogger implements LoggerService {
  private readonly state: LoggerState;

  constructor(options: AppLoggerOptions | LoggerState, private readonly bound: Partial<LogContext> = {}) {
    this.state = 'failedTransports' in options ? options : { options, failedTransports: new Set() };
  }

  child(context: Partial<LogContext>): AppLogger {
    return new AppLogger(this.state, { ...this.bound, ...context });
  }

  // --- App API (also accepts Nest's (message, context) / (message, stack, context) calls) ---

  debug(message: any, ...params: any[]) {
    this.fromNest('debug', message, params);
  }

  verbose(message: any, ...params: any[]) {
    this.fromNest('debug', message, params);
  }

  log(message: any, ...params: any[]) {
    this.fromNest('info', message, params);
  }

  info(message: string, extra?: Record<string, unknown>) {
    this.emit('info', message, undefined, extra);
  }

  warn(message: any, ...params: any[]) {
    this.fromNest('warn', message, params);
  }

  error(message: any, ...params: any[]) {
    // App style: error(message, error?, extra?)
    if (params.length > 0 && typeof params[0] !== 'string') {
      this.emit('error', String(message), params[0], params[1]);
      return;
    }
    if (message instanceof Error) {
      this.emit('error', message.message, message, undefined, this.moduleFrom(params));
      return;
    }
    // Nest style: error(message, stack?, context?)
    const strings = params.filter((p) => typeof p === 'string') as string[];
    const stack = strings.find((s) => STACK_LINE.test(s));
    const module = strings.filter((s) => s !== stack).pop();
    const error = stack ? Object.assign(new Error(String(message)), { stack }) : undefined;
    this.emit('error', String(message), error, undefined, module);
  }

  fatal(message: any, ...params: any[]) {
    this.error(message, ...params);
  }

  setUser(user: LogUser | null) {
    for (const transport of this.state.options.transports) {
      this.safely(transport, () => transport.setUser?.(user));
    }
  }

  async flush(timeoutMs = 2000) {
    await Promise.all(
      this.state.options.transports.map((t) => t.flush?.(timeoutMs).catch(() => undefined)),
    );
  }

  // --- internals ---

  private fromNest(level: LogLevel, message: any, params: any[]) {
    if (message instanceof Error) {
      this.emit(level, message.message, message, undefined, this.moduleFrom(params));
      return;
    }
    const extra = params.find((p) => p && typeof p === 'object') as Record<string, unknown> | undefined;
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    this.emit(level, text, undefined, extra, this.moduleFrom(params));
  }

  private moduleFrom(params: any[]): string | undefined {
    const last = params[params.length - 1];
    return typeof last === 'string' ? last : undefined;
  }

  private emit(
    level: LogLevel,
    message: string,
    error?: unknown,
    extra?: Record<string, unknown>,
    module?: string,
  ) {
    const { options } = this.state;
    if (LOG_LEVEL_WEIGHT[level] < LOG_LEVEL_WEIGHT[options.level]) return;

    const request = getContext();
    const entry: LogEntry = {
      level,
      message,
      timestamp: new Date().toISOString(),
      ...(error !== undefined && { error: serializeError(error) }),
      context: {
        env: options.env,
        release: options.release,
        runtime: 'node',
        ...(request && {
          requestId: request.requestId,
          method: request.method,
          route: request.route,
          userId: request.userId,
          userRole: request.userRole,
        }),
        ...this.bound,
        ...(module && { module }),
      },
      ...(extra && { extra: redact(extra) }),
    };

    const capture = level === 'error' && error !== undefined && isReportable(error);

    for (const transport of options.transports) {
      if (transport.minLevel && LOG_LEVEL_WEIGHT[level] < LOG_LEVEL_WEIGHT[transport.minLevel]) continue;
      this.safely(transport, () => transport.log(entry));
      if (capture) this.safely(transport, () => transport.captureException?.(error, entry));
    }
  }

  /** A broken transport must never break the caller (or recurse into the logger). */
  private safely(transport: LogTransport, fn: () => void) {
    try {
      fn();
    } catch (e) {
      if (this.state.failedTransports.has(transport.name)) return;
      this.state.failedTransports.add(transport.name);
      // eslint-disable-next-line no-console
      console.error(`[logger] transport "${transport.name}" failed; further failures are silenced`, e);
    }
  }
}

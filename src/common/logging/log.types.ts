export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface LogContext {
  requestId?: string;
  userId?: string;
  userRole?: string;
  route?: string;
  method?: string;
  module?: string;
  env: string;
  release?: string;
  runtime?: 'node' | 'browser' | 'edge';
}

export interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  code?: string | number;
  status?: number;
  cause?: SerializedError;
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  error?: SerializedError;
  context: LogContext;
  extra?: Record<string, unknown>;
}

export interface LogUser {
  id: string;
  role?: string;
}

export interface LogTransport {
  readonly name: string;
  minLevel?: LogLevel;
  log(entry: LogEntry): void;
  captureException?(error: unknown, entry: LogEntry): void;
  setUser?(user: LogUser | null): void;
  flush?(timeoutMs?: number): Promise<void>;
}

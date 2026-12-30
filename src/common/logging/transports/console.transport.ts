import { LogEntry, LogLevel, LogTransport, SerializedError } from '../log.types';

export type ConsoleFormat = 'pretty' | 'json';

const COLORS: Record<LogLevel, string> = {
  debug: '\x1b[90m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
};
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

const formatError = (error: SerializedError, indent = ''): string => {
  const head = `${indent}${error.name}: ${error.message}${error.code !== undefined ? ` (code ${error.code})` : ''}`;
  const stack = error.stack ? `\n${indent}${error.stack.split('\n').slice(1).join(`\n${indent}`)}` : '';
  const cause = error.cause ? `\n${indent}Caused by: ${formatError(error.cause, indent + '  ').trimStart()}` : '';
  return head + stack + cause;
};

/** Writes to stdout/stderr: colored one-liners for local dev, one JSON object per line for prod. */
export class ConsoleTransport implements LogTransport {
  readonly name = 'console';
  private readonly color = process.stdout.isTTY;

  constructor(private readonly format: ConsoleFormat = 'pretty') {}

  log(entry: LogEntry) {
    const stream = entry.level === 'error' || entry.level === 'warn' ? process.stderr : process.stdout;
    stream.write((this.format === 'json' ? JSON.stringify(entry) : this.pretty(entry)) + '\n');
  }

  private pretty(entry: LogEntry): string {
    const { context, level } = entry;
    const paint = (code: string, text: string) => (this.color ? `${code}${text}${RESET}` : text);

    const time = entry.timestamp.slice(11, 23);
    const tags = [
      context.requestId && `req=${context.requestId.slice(0, 8)}`,
      context.userId && `user=${context.userId}${context.userRole ? `(${context.userRole})` : ''}`,
    ]
      .filter(Boolean)
      .join(' ');

    let line = `${paint(DIM, time)} ${paint(COLORS[level], level.toUpperCase().padEnd(5))}`;
    if (context.module) line += ` ${paint(DIM, `[${context.module}]`)}`;
    line += ` ${entry.message}`;
    if (tags) line += ` ${paint(DIM, tags)}`;
    if (entry.extra && Object.keys(entry.extra).length) line += ` ${paint(DIM, JSON.stringify(entry.extra))}`;
    if (entry.error) line += `\n${formatError(entry.error, '  ')}`;
    return line;
  }
}

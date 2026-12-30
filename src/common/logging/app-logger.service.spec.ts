import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { AppLogger } from './app-logger.service';
import { LogEntry, LogTransport } from './log.types';
import { runWithContext } from './request-context';

const makeTransport = (overrides: Partial<LogTransport> = {}) => {
  const entries: LogEntry[] = [];
  const captured: unknown[] = [];
  const transport: LogTransport = {
    name: 'memory',
    log: (entry) => entries.push(entry),
    captureException: (error) => captured.push(error),
    ...overrides,
  };
  return { transport, entries, captured };
};

const makeLogger = (transports: LogTransport[], level: 'debug' | 'info' | 'warn' | 'error' = 'debug') =>
  new AppLogger({ level, env: 'test', transports });

describe('AppLogger', () => {
  it('fans out to every transport', () => {
    const a = makeTransport();
    const b = makeTransport({ name: 'other' });
    makeLogger([a.transport, b.transport]).info('hello');
    expect(a.entries).toHaveLength(1);
    expect(b.entries).toHaveLength(1);
  });

  it('drops entries below the global and per-transport level', () => {
    const all = makeTransport();
    const warnOnly = makeTransport({ name: 'warn-only', minLevel: 'warn' });
    const logger = makeLogger([all.transport, warnOnly.transport], 'info');

    logger.debug('ignored');
    logger.info('kept');
    logger.warn('kept too');

    expect(all.entries.map((e) => e.message)).toEqual(['kept', 'kept too']);
    expect(warnOnly.entries.map((e) => e.message)).toEqual(['kept too']);
  });

  it('captures 5xx and unknown errors, but not 4xx', () => {
    const t = makeTransport();
    const logger = makeLogger([t.transport]);

    logger.error('boom', new Error('unknown'));
    logger.error('server', new InternalServerErrorException('x'));
    logger.error('client', new BadRequestException('x'));

    expect(t.entries).toHaveLength(3);
    expect(t.captured).toHaveLength(2);
  });

  it('serializes the cause chain', () => {
    const t = makeTransport();
    const root = Object.assign(new Error('replica set required'), { code: 20 });
    makeLogger([t.transport]).error('failed', new InternalServerErrorException('Failed', { cause: root }));

    expect(t.entries[0].error).toMatchObject({
      status: 500,
      cause: { message: 'replica set required', code: 20 },
    });
  });

  it('adds request context and child bindings, and redacts extra', () => {
    const t = makeTransport();
    const logger = makeLogger([t.transport]).child({ module: 'InvoiceService' });

    runWithContext({ requestId: 'req-12345678', userId: 'u1', userRole: 'admin' }, () =>
      logger.warn('careful', { password: 'secret', id: 1 }),
    );

    expect(t.entries[0].context).toMatchObject({
      requestId: 'req-12345678',
      userId: 'u1',
      userRole: 'admin',
      module: 'InvoiceService',
    });
    expect(t.entries[0].extra).toEqual({ password: '[REDACTED]', id: 1 });
  });

  it('isolates a throwing transport', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const good = makeTransport();
    const broken = makeTransport({
      name: 'broken',
      log: () => {
        throw new Error('down');
      },
    });
    const logger = makeLogger([broken.transport, good.transport]);

    expect(() => {
      logger.info('one');
      logger.info('two');
    }).not.toThrow();
    expect(good.entries).toHaveLength(2);
    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('understands Nest-style calls', () => {
    const t = makeTransport();
    const logger = makeLogger([t.transport]);

    logger.log('Mapped route', 'RouterExplorer');
    logger.error('Crashed', 'Error: x\n    at foo (file.ts:1:1)', 'ExceptionsHandler');

    expect(t.entries[0]).toMatchObject({ level: 'info', context: { module: 'RouterExplorer' } });
    expect(t.entries[1]).toMatchObject({ level: 'error', context: { module: 'ExceptionsHandler' } });
    expect(t.entries[1].error?.stack).toContain('at foo');
  });
});

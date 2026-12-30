import { ArgumentsHost, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Error as MongooseError } from 'mongoose';
import { AppLogger } from '../logging/app-logger.service';
import { LogEntry } from '../logging/log.types';
import { runWithContext } from '../logging/request-context';
import { AllExceptionsFilter, toErrorResponse } from './all-exceptions.filter';

describe('toErrorResponse', () => {
  it('keeps HttpException status and message', () => {
    expect(toErrorResponse(new NotFoundException('Customer not found'))).toEqual({
      status: 404,
      message: 'Customer not found',
      error: 'Not Found',
    });
  });

  it('maps a Mongoose CastError to 400', () => {
    const cast = new MongooseError.CastError('ObjectId', 'bad-id', '_id');
    expect(toErrorResponse(cast)).toMatchObject({ status: 400, message: 'Invalid _id' });
  });

  it('maps a duplicate key error to 409', () => {
    const dup = Object.assign(new Error('E11000'), { code: 11000, keyValue: { email: 'a@b.c' } });
    expect(toErrorResponse(dup)).toMatchObject({ status: 409, message: 'Duplicate value for email' });
  });

  it('hides unknown error messages', () => {
    expect(toErrorResponse(new Error('connection string leaked'))).toEqual({
      status: 500,
      message: 'Internal server error',
      error: 'Internal Server Error',
    });
  });
});

describe('AllExceptionsFilter', () => {
  const setup = () => {
    const entries: LogEntry[] = [];
    const captured: unknown[] = [];
    const logger = new AppLogger({
      level: 'debug',
      env: 'test',
      transports: [{ name: 'memory', log: (e) => entries.push(e), captureException: (e) => captured.push(e) }],
    });
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'POST', originalUrl: '/api/invoices/add', url: '/api/invoices/add', body: { password: 'x' }, query: {} }),
      }),
    } as unknown as ArgumentsHost;
    return { filter: new AllExceptionsFilter(logger), host, status, json, entries, captured };
  };

  it('logs 4xx as warn without capturing', () => {
    const { filter, host, status, entries, captured } = setup();
    filter.catch(new NotFoundException('nope'), host);
    expect(status).toHaveBeenCalledWith(404);
    expect(entries[0].level).toBe('warn');
    expect(captured).toHaveLength(0);
  });

  it('logs 5xx as error, captures it, redacts the body and returns the request id', () => {
    const { filter, host, json, entries, captured } = setup();
    runWithContext({ requestId: 'req-12345678' }, () =>
      filter.catch(new InternalServerErrorException('Failed to create invoice'), host),
    );
    expect(entries[0].level).toBe('error');
    expect(entries[0].extra).toMatchObject({ body: { password: '[REDACTED]' } });
    expect(captured).toHaveLength(1);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 500, message: 'Failed to create invoice', requestId: 'req-12345678' }),
    );
  });
});

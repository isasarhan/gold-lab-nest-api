import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';
import { Error as MongooseError } from 'mongoose';
import { AppLogger } from '../logging/app-logger.service';
import { getContext } from '../logging/request-context';

interface ErrorResponse {
  status: number;
  message: string | string[];
  error: string;
  /** Set by errors the web app translates, with the values its text needs. */
  code?: string;
  params?: Record<string, unknown>;
}

const DUPLICATE_KEY = 11000;

/** Maps any thrown value to an HTTP status + client-safe message. */
export function toErrorResponse(exception: unknown): ErrorResponse {
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const body = exception.getResponse();
    const message =
      typeof body === 'object' && body && 'message' in body ? (body as any).message : body;
    const error =
      typeof body === 'object' && body && 'error' in body ? (body as any).error : HttpStatus[status];
    const { code, params } = (typeof body === 'object' && body ? body : {}) as Pick<ErrorResponse, 'code' | 'params'>;
    return { status, message, error, ...(code && { code }), ...(params && { params }) };
  }

  if (exception instanceof MongooseError.CastError) {
    return { status: HttpStatus.BAD_REQUEST, message: `Invalid ${exception.path}`, error: 'Bad Request' };
  }

  if (exception instanceof MongooseError.ValidationError) {
    return {
      status: HttpStatus.BAD_REQUEST,
      message: Object.values(exception.errors).map((e) => e.message),
      error: 'Bad Request',
    };
  }

  if ((exception as any)?.code === DUPLICATE_KEY) {
    const fields = Object.keys((exception as any).keyValue ?? {}).join(', ') || 'unique field';
    return { status: HttpStatus.CONFLICT, message: `Duplicate value for ${fields}`, error: 'Conflict' };
  }

  // Unknown error: never leak its message to the client.
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Internal server error',
    error: 'Internal Server Error',
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger: AppLogger;

  constructor(logger: AppLogger) {
    this.logger = logger.child({ module: 'ExceptionsFilter' });
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const { status, message, error, code, params } = toErrorResponse(exception);
    const requestId = getContext()?.requestId;

    const summary = `${request.method} ${request.originalUrl} → ${status}`;
    if (status >= 500) {
      this.logger.error(summary, exception, { body: request.body, query: request.query });
    } else {
      this.logger.warn(summary, { message });
    }

    response.status(status).json({
      statusCode: status,
      message,
      error,
      ...(code && { code }),
      ...(params && { params }),
      timestamp: new Date().toISOString(),
      path: request.url,
      ...(requestId && { requestId }),
    });
  }
}

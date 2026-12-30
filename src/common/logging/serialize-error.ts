import { SerializedError } from './log.types';

const MAX_CAUSE_DEPTH = 5;

const statusOf = (error: any): number | undefined => {
  if (typeof error?.getStatus === 'function') return error.getStatus();
  if (typeof error?.status === 'number') return error.status;
  if (typeof error?.statusCode === 'number') return error.statusCode;
  return undefined;
};

export function serializeError(error: unknown, depth = 0): SerializedError {
  if (error instanceof Error) {
    const anyError = error as any;
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      ...(anyError.code !== undefined && { code: anyError.code }),
      ...(statusOf(error) !== undefined && { status: statusOf(error) }),
      ...(anyError.cause !== undefined &&
        depth < MAX_CAUSE_DEPTH && { cause: serializeError(anyError.cause, depth + 1) }),
    };
  }

  // Non-Error values that were thrown (strings, plain objects, ...).
  let message: string;
  try {
    message = typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    message = String(error);
  }
  return { name: 'NonError', message };
}

/** Server's fault (5xx or no status at all) — worth sending to an error tracker. */
export function isReportable(error: unknown): boolean {
  const status = statusOf(error);
  return status === undefined || status >= 500;
}

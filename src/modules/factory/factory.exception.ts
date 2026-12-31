import { HttpException, HttpStatus } from '@nestjs/common';

export type FactoryErrorCode =
  | 'FACTORY_INSUFFICIENT_GOLD'
  | 'FACTORY_INSUFFICIENT_COUNT'
  | 'FACTORY_ROUTE_NOT_ALLOWED'
  | 'FACTORY_LINE_NOT_ALLOWED'
  | 'FACTORY_LINE_NOT_READY'
  | 'FACTORY_UNKNOWN_SECTION'
  | 'FACTORY_UNKNOWN_VALUE'
  | 'FACTORY_WORKER_REQUIRED'
  | 'FACTORY_WORKER_NOT_ALLOWED'
  | 'FACTORY_WORKER_NOT_IN_SECTION'
  | 'FACTORY_COUNT_REQUIRED'
  | 'FACTORY_COUNT_NOT_ALLOWED'
  | 'FACTORY_KARAT_GROUP_REQUIRED'
  | 'FACTORY_KARAT_GROUP_MISMATCH'
  | 'FACTORY_KARAT_NOT_ALLOWED'
  | 'FACTORY_FUTURE_DATE'
  | 'FACTORY_ALREADY_REVERSED'
  | 'FACTORY_CANNOT_REVERSE'
  | 'FACTORY_ALREADY_LIVE'
  | 'FACTORY_REASON_REQUIRED'
  | 'FACTORY_BEFORE_CLOSING'
  | 'FACTORY_CLOSED'
  | 'FACTORY_CLOSING_STALE'
  | 'FACTORY_NOTHING_TO_CLOSE'
  | 'FACTORY_NOT_LATEST_CLOSING'
  | 'FACTORY_PART_OF_MELT'
  | 'FACTORY_PART_OF_CLOSING'
  | 'FACTORY_SECTION_EXISTS'
  | 'FACTORY_KARAT_RANGE_INVALID'
  | 'FACTORY_VALUE_FIXED'
  | 'FACTORY_SECTION_IN_USE'
  | 'FACTORY_SECTION_FIXED';

/** `code` and `params` let the web app show the error in Arabic; `message` is for logs and other clients. */
export class FactoryException extends HttpException {
  constructor(
    readonly code: FactoryErrorCode,
    message: string,
    params: Record<string, string | number> = {},
    status = HttpStatus.UNPROCESSABLE_ENTITY,
  ) {
    super({ message, code, params }, status);
  }
}

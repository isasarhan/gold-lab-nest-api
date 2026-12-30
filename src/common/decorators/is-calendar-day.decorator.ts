import { applyDecorators } from '@nestjs/common';
import { IsDateString, Matches } from 'class-validator';

/** A real day written as yyyy-MM-dd, without a time, so it means the same day in every time zone. */
export const IsCalendarDay = () =>
  applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message: '$property must be a day like 2026-01-31' }),
    IsDateString({ strict: true }),
  );

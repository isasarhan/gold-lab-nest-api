import { IsMongoId, IsOptional } from 'class-validator';
import { IsCalendarDay } from 'src/common/decorators/is-calendar-day.decorator';
import { Pagination } from 'src/common/types/filter';

export class GetSalaryPaymentsFilterDto extends Pagination {
  @IsCalendarDay()
  startDate: string;

  /** Included in the results. */
  @IsCalendarDay()
  endDate: string;

  @IsMongoId()
  @IsOptional()
  employee?: string;
}

import { IsEnum, IsMongoId, IsOptional } from 'class-validator';
import { IsCalendarDay } from 'src/common/decorators/is-calendar-day.decorator';
import { Pagination } from 'src/common/types/filter';
import { ExpenseType } from '../schema/expense.schema';

export class GetExpensesFilterDto extends Pagination {
  @IsMongoId()
  @IsOptional()
  category?: string;

  @IsEnum(ExpenseType)
  @IsOptional()
  type?: ExpenseType;

  @IsCalendarDay()
  @IsOptional()
  startDate?: string;

  /** Included in the results. */
  @IsCalendarDay()
  @IsOptional()
  endDate?: string;
}

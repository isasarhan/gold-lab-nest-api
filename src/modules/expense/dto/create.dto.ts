import { Transform } from 'class-transformer';
import { IsEnum, IsMongoId, IsNumber, IsOptional, IsPositive, IsString } from 'class-validator';
import { IsCalendarDay } from 'src/common/decorators/is-calendar-day.decorator';
import { ExpenseType } from '../schema/expense.schema';

export class CreateExpenseDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  description?: string;

  @IsCalendarDay()
  date: string;

  @IsMongoId()
  category: string;

  @IsEnum(ExpenseType)
  type: ExpenseType;
}

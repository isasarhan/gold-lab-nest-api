import { IsEnum, IsMongoId, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';
import { IsCalendarDay } from 'src/common/decorators/is-calendar-day.decorator';
import { PaymentTypeEnum } from '../schema/salary-payment.schema';

export class CreateSalaryPaymentDto {
  @IsMongoId()
  @IsNotEmpty()
  employee: string;

  @IsCalendarDay()
  date: string;

  @IsNumber()
  @IsNotEmpty()
  amount: number;

  @IsNotEmpty()
  @IsEnum(PaymentTypeEnum)
  type: PaymentTypeEnum;

  @IsOptional()
  @IsString()
  description?: string;
}

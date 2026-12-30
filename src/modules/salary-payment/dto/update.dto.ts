import { OmitType } from '@nestjs/mapped-types';
import { CreateSalaryPaymentDto } from './create.dto';

/** The employee can't be changed: delete the payment and add it to the right one. */
export class UpdateSalaryPaymentDto extends OmitType(CreateSalaryPaymentDto, ['employee'] as const) {}

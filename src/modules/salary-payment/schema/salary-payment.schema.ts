import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import { HydratedDocument, Types } from 'mongoose';

/** The employee as they were when paid, so later raises don't change old payments. */
@Schema({ _id: false })
class PaidEmployee {
  @Prop({ type: Types.ObjectId, ref: 'Employee', required: true })
  _id: Types.ObjectId;

  @Prop()
  name: string;

  @Prop()
  salary: number;
}

const PaidEmployeeSchema = SchemaFactory.createForClass(PaidEmployee);

export enum PaymentTypeEnum {
  Bonus = 'bonus',
  Advance = 'advance',
  Overtime = 'overtime',
  Commission = 'commission',
  Monthly = 'monthly',
}

@Schema({ timestamps: true })
export class SalaryPayment {
  @Prop({ type: PaidEmployeeSchema, required: true })
  @Type(() => PaidEmployee)
  employee: PaidEmployee;

  /** The day it was paid, stored as midnight UTC. */
  @Prop({ type: Date, required: true, index: true })
  date: Date;

  @Prop({ required: true })
  amount: number;

  @Prop({ type: String, enum: PaymentTypeEnum, default: PaymentTypeEnum.Monthly })
  type: PaymentTypeEnum;

  @Prop()
  description?: string;
}

export type SalaryPaymentDocument = HydratedDocument<SalaryPayment>;
export const SalaryPaymentSchema = SchemaFactory.createForClass(SalaryPayment);

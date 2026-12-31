import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { ExpenseCategory } from '../expense-category/schema/expense-category.schema';

export enum ExpenseType {
  OneTime = 'one-time',
  Monthly = 'monthly',
}

@Schema({ timestamps: true })
export class Expense {
  /** In USD. */
  @Prop({ required: true })
  amount: number;

  @Prop()
  description?: string;

  /** The day it was paid, stored as midnight UTC. */
  @Prop({ type: Date, required: true, index: true })
  date: Date;

  @Prop({ type: Types.ObjectId, ref: ExpenseCategory.name, required: true, index: true })
  category: Types.ObjectId;

  /** Only a label: monthly expenses aren't created automatically. */
  @Prop({ type: String, enum: ExpenseType, default: ExpenseType.OneTime })
  type: ExpenseType;
}

export type ExpenseDocument = HydratedDocument<Expense>;
export const ExpenseSchema = SchemaFactory.createForClass(Expense);

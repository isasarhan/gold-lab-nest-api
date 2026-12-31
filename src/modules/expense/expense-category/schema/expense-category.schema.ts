import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** Compares names ignoring case, so "Rent" and "rent" are the same category. */
export const CATEGORY_COLLATION = { locale: 'en', strength: 2 };

@Schema({ timestamps: true })
export class ExpenseCategory {
  @Prop({ required: true })
  name: string;
}

export type ExpenseCategoryDocument = HydratedDocument<ExpenseCategory>;
export const ExpenseCategorySchema = SchemaFactory.createForClass(ExpenseCategory);
ExpenseCategorySchema.index({ name: 1 }, { unique: true, collation: CATEGORY_COLLATION });

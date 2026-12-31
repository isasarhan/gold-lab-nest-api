import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';

/** What one holder has of one karat group. Only PostingService writes it, together with the movement. */
@Schema({ timestamps: true })
export class GoldBalance {
  @Prop({ required: true })
  section: string;

  @Prop({ type: Types.ObjectId, ref: 'Employee', default: null })
  employee: Types.ObjectId | null;

  @Prop({ type: String, enum: Karat, required: true })
  karatGroup: Karat;

  @Prop({ required: true, default: 0 })
  weightMg: number;

  /** Pure gold in 995. */
  @Prop({ required: true, default: 0 })
  pureMg: number;

  @Prop({ required: true, default: 0 })
  count: number;
}

export const GoldBalanceSchema = SchemaFactory.createForClass(GoldBalance);
GoldBalanceSchema.index({ section: 1, employee: 1, karatGroup: 1 }, { unique: true });

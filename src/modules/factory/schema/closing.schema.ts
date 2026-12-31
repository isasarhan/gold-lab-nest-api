import { Prop, raw, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';

interface CountedGold { weightMg: number; count: number }

export interface ClosingLine {
  karatGroup: Karat;
  expected: CountedGold;
  weighed: CountedGold;
  /** Pure gold of the difference; below zero for a gain. */
  lossPureMg: number;
}

const counted = () => raw({ _id: false, weightMg: Number, count: Number });

/** جرد: what one holder should have, against what was weighed. The difference is their loss. */
@Schema({ timestamps: true })
export class Closing {
  @Prop({ required: true, unique: true })
  no: number;

  @Prop({ type: Date, required: true })
  date: Date;

  @Prop({ required: true })
  section: string;

  @Prop({ type: Types.ObjectId, ref: 'Employee', default: null })
  employee: Types.ObjectId | null;

  @Prop({ type: [raw({ _id: false, karatGroup: { type: String, enum: Karat }, expected: counted(), weighed: counted(), lossPureMg: Number })] })
  lines: ClosingLine[];

  /** The last movement it includes. Those up to it can't be reversed any more. */
  @Prop({ required: true })
  lastMovementNo: number;

  @Prop({ type: String, default: null })
  reason: string | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reversedAt: Date | null;

  @Prop({ required: true, unique: true })
  requestId: string;
}

export const ClosingSchema = SchemaFactory.createForClass(Closing);
ClosingSchema.index({ section: 1, employee: 1, date: -1 });

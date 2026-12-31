import { Prop, raw, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';
import { GoldHolder } from './gold-movement.schema';

/** One melt: what went in, the alloy added, and what came out. Its movements have its id. */
@Schema({ timestamps: true })
export class Melt {
  @Prop({ required: true, unique: true })
  no: number;

  @Prop({ type: Date, required: true, index: true })
  date: Date;

  @Prop({ required: true })
  line: string;

  /** Who melted it, when known. */
  @Prop({ type: Types.ObjectId, ref: 'Employee', default: null })
  employee: Types.ObjectId | null;

  @Prop({
    type: [raw({ _id: false, section: String, karatGroup: { type: String, enum: Karat }, form: String, color: String, weightMg: Number, pureMg: Number, count: Number })],
  })
  inputs: {
    section: string; karatGroup: Karat; form: string; color: string | null; weightMg: number; pureMg: number; count: number | null;
  }[];

  /** Metal added that has no gold in it. */
  @Prop({ required: true, default: 0 })
  alloyMg: number;

  @Prop({
    type: raw({
      _id: false, section: String, employee: { type: Types.ObjectId, ref: 'Employee', default: null },
      karatGroup: { type: String, enum: Karat }, fineness: Number, color: String, weightMg: Number, pureMg: Number,
    }),
    required: true,
  })
  output: GoldHolder & { karatGroup: Karat; fineness: number; color: string | null; weightMg: number; pureMg: number };

  /** Weight in + alloy − weight out. */
  @Prop({ required: true })
  lossMg: number;

  /** Pure gold in − pure gold out. Also changes when the karat that came out isn't the expected one. */
  @Prop({ required: true })
  lossPureMg: number;

  @Prop({ type: String, default: null })
  batchNo: string | null;

  @Prop({ type: String, default: null })
  note: string | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Date, default: null })
  reversedAt: Date | null;

  @Prop({ required: true, unique: true })
  requestId: string;
}

export const MeltSchema = SchemaFactory.createForClass(Melt);

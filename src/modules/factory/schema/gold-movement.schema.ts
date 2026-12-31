import { Prop, raw, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';
import { MovementKind } from '../factory.constants';

export interface GoldHolder {
  section: string;
  /** Null when the section itself holds the gold. */
  employee: Types.ObjectId | null;
}

const holder = () =>
  raw({ _id: false, section: { type: String, required: true }, employee: { type: Types.ObjectId, ref: 'Employee', default: null } });

/** One handover. Never edited or deleted: a mistake is reversed by a new movement. */
@Schema({ timestamps: true })
export class GoldMovement {
  /** 1, 2, 3... in the order they were saved. */
  @Prop({ required: true, unique: true })
  no: number;

  @Prop({ type: String, enum: MovementKind, required: true })
  kind: MovementKind;

  /** Null for an opening balance, and for what comes out of a melt. */
  @Prop({ type: holder(), default: null })
  from: GoldHolder | null;

  @Prop({ type: holder(), default: null })
  to: GoldHolder | null;

  @Prop({ required: true })
  line: string;

  @Prop({ type: String, enum: Karat, required: true })
  karatGroup: Karat;

  /** Exact karat in thousandths: 746.25 is 746250. */
  @Prop({ required: true })
  fineness: number;

  /** 0 when only the count changes, for broken or missing pieces. */
  @Prop({ required: true, min: 0 })
  weightMg: number;

  /** Pure gold in 995. */
  @Prop({ required: true })
  pureMg: number;

  /** What each side's balance changed by. They differ from `pureMg` and `count` only in special cases,
   * such as pieces made in a section, or a reversal after the giver's average karat moved. */
  @Prop({ required: true, default: 0 })
  pureOutMg: number;

  @Prop({ required: true, default: 0 })
  pureInMg: number;

  @Prop({ type: Number, default: null })
  count: number | null;

  @Prop({ required: true, default: 0 })
  countOut: number;

  @Prop({ required: true, default: 0 })
  countIn: number;

  @Prop({ required: true })
  form: string;

  @Prop({ type: String, default: null })
  color: string | null;

  @Prop({ type: String, default: null })
  batchNo: string | null;

  @Prop({ type: String, default: null })
  note: string | null;

  @Prop({ type: Date, required: true })
  date: Date;

  /** Set on the movements of a melt or a closing count: those are only reversed together. */
  @Prop({ type: Types.ObjectId, ref: 'Melt' })
  meltId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Closing' })
  closingId?: Types.ObjectId;

  /** For gold recovered from dust: the section whose loss it reduces. */
  @Prop()
  recoveredFrom?: string;

  /** The movement this one cancels. */
  @Prop({ type: Types.ObjectId, ref: 'GoldMovement' })
  reversalOf?: Types.ObjectId;

  /** The movement that cancelled this one. */
  @Prop({ type: Types.ObjectId, ref: 'GoldMovement', default: null })
  reversedBy: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  /** Made by the form, so a double-click or a retry saves once. */
  @Prop({ required: true, unique: true })
  requestId: string;
}

export const GoldMovementSchema = SchemaFactory.createForClass(GoldMovement);
GoldMovementSchema.index({ date: -1, no: -1 });
GoldMovementSchema.index({ 'from.employee': 1 });
GoldMovementSchema.index({ 'to.employee': 1 });
GoldMovementSchema.index({ batchNo: 1 });
GoldMovementSchema.index({ reversalOf: 1 }, { unique: true, partialFilterExpression: { reversalOf: { $exists: true } } });

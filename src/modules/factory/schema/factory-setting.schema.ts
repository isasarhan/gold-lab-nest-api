import { Prop, raw, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Karat } from 'src/modules/order/schema/order.schema';
import { KaratRange } from 'src/utils/factory-gold';

/** One document. */
@Schema({ timestamps: true, collection: 'factorysettings' })
export class FactorySetting {
  @Prop({ required: true, unique: true, default: 'factory' })
  key: string;

  @Prop({
    type: [raw({ _id: false, group: { type: String, enum: Karat }, defaultKarat: Number, min: Number, max: Number })],
  })
  karatRanges: KaratRange[];

  @Prop({ type: [String] })
  colors: string[];

  @Prop({ type: [String] })
  forms: string[];

  /** Entries before go-live are practice: `npm run factory:reset` clears them, and refuses once this is set. */
  @Prop({ type: Date, default: null })
  goLiveDate: Date | null;

  /** Number of the last movement. Every posting changes it, so postings run one after the other. */
  @Prop({ default: 0 })
  lastMovementNo: number;

  @Prop({ default: 0 })
  lastMeltNo: number;

  @Prop({ default: 0 })
  lastClosingNo: number;

  /** Changed with a section's rules, so that waits for a handover that is being saved. */
  @Prop({ default: 0 })
  sectionChanges: number;
}

export const FactorySettingSchema = SchemaFactory.createForClass(FactorySetting);

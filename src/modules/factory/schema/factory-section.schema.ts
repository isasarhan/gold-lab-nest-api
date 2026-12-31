import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { CountMode, SectionKind } from '../factory.constants';

@Schema({ timestamps: true })
export class FactorySection {
  @Prop({ required: true, unique: true })
  code: string;

  /** Codes of the lines that use this section. */
  @Prop({ type: [String], default: [] })
  lines: string[];

  @Prop({ type: String, enum: SectionKind, required: true })
  kind: SectionKind;

  @Prop({ type: String, enum: CountMode, required: true })
  countMode: CountMode;

  /** Codes of the sections gold can go to from here. */
  @Prop({ type: [String], default: [] })
  routesTo: string[];

  /** Gold here always belongs to a worker. False: the section itself can hold it (melting). */
  @Prop({ default: false })
  needsWorker: boolean;

  /** Loss above this % of the gold received is highlighted. Null: no limit. */
  @Prop({ type: Number, default: null, min: 0, max: 100 })
  allowedLossPct: number | null;

  @Prop({ default: 0 })
  order: number;

  @Prop({ default: true })
  active: boolean;
}

export const FactorySectionSchema = SchemaFactory.createForClass(FactorySection);

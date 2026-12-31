import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { LineMode } from '../factory.constants';

@Schema({ timestamps: true })
export class FactoryLine {
  @Prop({ required: true, unique: true })
  code: string;

  @Prop({ type: String, enum: LineMode, required: true })
  mode: LineMode;

  @Prop({ default: 0 })
  order: number;

  @Prop({ default: true })
  active: boolean;
}

export const FactoryLineSchema = SchemaFactory.createForClass(FactoryLine);

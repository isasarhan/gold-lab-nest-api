  import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
  import { HydratedDocument, Types } from 'mongoose';

  @Schema({ timestamps: true })
  export class Invoice {
    @Prop()
    invoiceNb: string;

    @Prop({ type: Types.ObjectId, ref: 'Customer', required: true })
    customer: Types.ObjectId;

    @Prop({ type: [Types.ObjectId], ref: 'Order', required: true })
    orders: Types.ObjectId[];

    @Prop({ default: 0 })
    totalWeight: number;

    @Prop({ default: 0 })
    totalCash: number;

    @Prop({ default: Date.now })
    date: Date;
}
export type InvoiceDocument = HydratedDocument<Invoice>;

export const InvoiceSchema = SchemaFactory.createForClass(Invoice);

// The list of every customer is sorted this way.
InvoiceSchema.index({ date: -1, createdAt: -1, _id: -1 });

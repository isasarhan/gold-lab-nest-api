import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ timestamps: true })
export class Employee {
  @Prop({ required: true })
  name: string;

  @Prop()
  position: string;

  @Prop({ type: String })
  phone?: string | null;

  @Prop()
  email: string;

  @Prop()
  salary: number

  /** Codes of the factory sections this person works in, e.g. `engraving`. */
  @Prop({ type: [String], default: [] })
  sections: string[];

  /** False hides the person from factory handovers. Records from before this field count as active. */
  @Prop({ default: true })
  active: boolean;
}

export const EmployeeSchema = SchemaFactory.createForClass(Employee);

// Phones are unique, but only when there is one. The old index `phone_1` also refuses a second employee
// without a phone: `npm run migrate:employee-phone -- --apply` drops it on an existing database.
EmployeeSchema.index(
  { phone: 1 },
  { name: 'phone_when_set', unique: true, partialFilterExpression: { phone: { $type: 'string' } } },
);

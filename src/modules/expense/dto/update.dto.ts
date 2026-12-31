import { CreateExpenseDto } from './create.dto';

/** Replaces the whole expense, so send every field; an empty description clears it. */
export class UpdateExpenseDto extends CreateExpenseDto {}

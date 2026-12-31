import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExpenseCategoryController } from './expense-category/expense-category.controller';
import { ExpenseCategoryService } from './expense-category/expense-category.service';
import { ExpenseCategory, ExpenseCategorySchema } from './expense-category/schema/expense-category.schema';
import { ExpenseController } from './expense.controller';
import { ExpenseService } from './expense.service';
import { Expense, ExpenseSchema } from './schema/expense.schema';

// Categories live here too: each service needs the other's collection.
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Expense.name, schema: ExpenseSchema },
      { name: ExpenseCategory.name, schema: ExpenseCategorySchema },
    ]),
  ],
  controllers: [ExpenseController, ExpenseCategoryController],
  providers: [ExpenseService, ExpenseCategoryService],
})
export class ExpenseModule {}

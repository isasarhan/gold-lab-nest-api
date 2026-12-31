import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Expense } from '../schema/expense.schema';
import { CreateExpenseCategoryDto } from './dto/create.dto';
import { UpdateExpenseCategoryDto } from './dto/update.dto';
import { CATEGORY_COLLATION, ExpenseCategory } from './schema/expense-category.schema';

@Injectable()
export class ExpenseCategoryService {
  constructor(
    @InjectModel(ExpenseCategory.name) private readonly model: Model<ExpenseCategory>,
    @InjectModel(Expense.name) private readonly expenseModel: Model<Expense>,
  ) {}

  create(dto: CreateExpenseCategoryDto) {
    return this.model.create(dto);
  }

  /** Every category, A→Z: the list is short and fills a dropdown. */
  findAll() {
    return this.model.find().collation(CATEGORY_COLLATION).sort({ name: 1 }).exec();
  }

  async findOne(id: string) {
    const category = await this.model.findById(id).exec();
    if (!category) throw new NotFoundException('Expense category not found');
    return category;
  }

  async update(id: string, dto: UpdateExpenseCategoryDto) {
    const category = await this.model.findByIdAndUpdate(id, dto, { new: true, runValidators: true }).exec();
    if (!category) throw new NotFoundException('Expense category not found');
    return category;
  }

  async remove(id: string): Promise<void> {
    const category = await this.findOne(id);
    if (await this.expenseModel.exists({ category: category._id })) {
      throw new ConflictException("This category has expenses, so it can't be deleted");
    }
    await category.deleteOne();
  }
}

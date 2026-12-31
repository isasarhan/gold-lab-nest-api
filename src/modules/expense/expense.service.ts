import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { IFilter } from 'src/common/types/filter';
import { NEWEST_FIRST } from 'src/common/utils/sort';
import { escapeRegex } from 'src/utils/escape-regex';
import { CreateExpenseDto } from './dto/create.dto';
import { GetExpensesFilterDto } from './dto/getAll.dto';
import { UpdateExpenseDto } from './dto/update.dto';
import { ExpenseCategoryService } from './expense-category/expense-category.service';
import { Expense } from './schema/expense.schema';

@Injectable()
export class ExpenseService {
  constructor(
    @InjectModel(Expense.name) private readonly model: Model<Expense>,
    private readonly categoryService: ExpenseCategoryService,
  ) {}

  async create({ category, date, ...rest }: CreateExpenseDto) {
    const { _id } = await this.categoryService.findOne(category);
    return this.model.create({ ...rest, date: new Date(date), category: _id });
  }

  filter({ category, type, startDate, endDate, searchTerm }: GetExpensesFilterDto): IFilter {
    const search = searchTerm?.trim();
    return {
      ...(category && { category: new Types.ObjectId(category) }),
      ...(type && { type }),
      ...((startDate || endDate) && {
        date: {
          ...(startDate && { $gte: new Date(startDate) }),
          // Expenses are stored at midnight UTC, so $lte includes the end day.
          ...(endDate && { $lte: new Date(endDate) }),
        },
      }),
      ...(search && { description: { $regex: escapeRegex(search), $options: 'i' } }),
    };
  }

  /** `totalAmount` covers every matching expense, not only this page. */
  async findAll(filters: IFilter, page: number = 1, limit: number = 20) {
    const [data, [totals]] = await Promise.all([
      this.model
        .find(filters)
        // Many expenses share a day: _id keeps their order the same on every page.
        .sort({ ...NEWEST_FIRST, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('category', 'name')
        .exec(),
      this.model
        .aggregate<{ count: number; amount: number }>([
          { $match: filters },
          { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
        ])
        .exec(),
    ]);
    const total = totals?.count ?? 0;

    return {
      data,
      total,
      page,
      pages: Math.ceil(total / limit),
      // Adding cents as floats leaves tails like 0.30000000000000004.
      totalAmount: Math.round((totals?.amount ?? 0) * 100) / 100,
    };
  }

  async findOne(id: string) {
    const expense = await this.model.findById(id).populate('category', 'name').exec();
    if (!expense) throw new NotFoundException('Expense not found');
    return expense;
  }

  async update(id: string, { category, date, ...rest }: UpdateExpenseDto) {
    const { _id } = await this.categoryService.findOne(category);
    const expense = await this.model
      .findByIdAndUpdate(id, { ...rest, date: new Date(date), category: _id }, { new: true, runValidators: true })
      .exec();
    if (!expense) throw new NotFoundException('Expense not found');
    return expense;
  }

  async remove(id: string): Promise<void> {
    const expense = await this.model.findByIdAndDelete(id).exec();
    if (!expense) throw new NotFoundException('Expense not found');
  }
}

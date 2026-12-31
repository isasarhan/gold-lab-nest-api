import { NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Types } from 'mongoose';
import { CreateExpenseDto } from './dto/create.dto';
import { ExpenseCategoryService } from './expense-category/expense-category.service';
import { ExpenseService } from './expense.service';
import { Expense, ExpenseType } from './schema/expense.schema';

const category = new Types.ObjectId();
const dto = {
  amount: 40.5,
  description: 'Coils',
  date: '2026-01-31',
  category: category.toString(),
  type: ExpenseType.OneTime,
};

describe('ExpenseService', () => {
  let service: ExpenseService;
  const model = { create: jest.fn(), findByIdAndUpdate: jest.fn(), findByIdAndDelete: jest.fn() };
  const categories = { findOne: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    categories.findOne.mockResolvedValue({ _id: category });
    const module = await Test.createTestingModule({
      providers: [
        ExpenseService,
        { provide: getModelToken(Expense.name), useValue: model },
        { provide: ExpenseCategoryService, useValue: categories },
      ],
    }).compile();
    service = module.get(ExpenseService);
  });

  it('stores the day at midnight UTC', async () => {
    await service.create(dto);
    expect(model.create).toHaveBeenCalledWith({ ...dto, category, date: new Date('2026-01-31T00:00:00.000Z') });
  });

  it("doesn't save an expense whose category is missing", async () => {
    categories.findOne.mockRejectedValue(new NotFoundException());
    await expect(service.create(dto)).rejects.toThrow(NotFoundException);
    await expect(service.update('x', dto)).rejects.toThrow(NotFoundException);
    expect(model.create).not.toHaveBeenCalled();
    expect(model.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('combines the filters and includes the first and last day', () => {
    expect(
      service.filter({
        category: category.toString(),
        type: ExpenseType.Monthly,
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        searchTerm: ' coil (x) ',
      }),
    ).toEqual({
      category,
      type: 'monthly',
      date: { $gte: new Date('2026-01-01T00:00:00Z'), $lte: new Date('2026-01-31T00:00:00Z') },
      description: { $regex: 'coil \\(x\\)', $options: 'i' },
    });
    expect(service.filter({})).toEqual({});
  });

  it('says when the expense to change or delete is missing', async () => {
    model.findByIdAndUpdate.mockReturnValue({ exec: () => Promise.resolve(null) });
    model.findByIdAndDelete.mockReturnValue({ exec: () => Promise.resolve(null) });
    await expect(service.update('x', dto)).rejects.toThrow(NotFoundException);
    await expect(service.remove('x')).rejects.toThrow(NotFoundException);
  });

  it.each([
    [{}, true],
    [{ amount: 0 }, false],
    [{ amount: 1.234 }, false],
    [{ description: undefined }, true],
    [{ description: '' }, true],
    [{ description: 5 }, false],
    [{ date: '2026-02-31' }, false],
    [{ type: 'weekly' }, false],
    [{ category: 'rent' }, false],
  ])('checks the details: %j', (change, valid) => {
    expect(validateSync(plainToInstance(CreateExpenseDto, { ...dto, ...change }))).toHaveLength(valid ? 0 : 1);
  });
});

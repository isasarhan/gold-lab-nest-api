import { NotFoundException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Types } from 'mongoose';
import { EmployeeService } from '../employee/employee.service';
import { GetSalaryPaymentsFilterDto } from './dto/getAll.dto';
import { SalaryPaymentService } from './salary-payment.service';
import { PaymentTypeEnum, SalaryPayment } from './schema/salary-payment.schema';

const employee = { _id: new Types.ObjectId(), name: 'Rami', salary: 1200, phone: '1' };

describe('SalaryPaymentService', () => {
  let service: SalaryPaymentService;
  const model = { create: jest.fn(), findByIdAndUpdate: jest.fn(), findByIdAndDelete: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        SalaryPaymentService,
        { provide: getModelToken(SalaryPayment.name), useValue: model },
        { provide: EmployeeService, useValue: { findOne: () => Promise.resolve(employee) } },
      ],
    }).compile();
    service = module.get(SalaryPaymentService);
  });

  it('stores the day at midnight UTC with the employee as they are now', async () => {
    await service.create({
      employee: employee._id.toString(),
      date: '2026-01-31',
      amount: 100,
      type: PaymentTypeEnum.Bonus,
    });
    expect(model.create).toHaveBeenCalledWith({
      amount: 100,
      type: 'bonus',
      date: new Date('2026-01-31T00:00:00.000Z'),
      employee: { _id: employee._id, name: 'Rami', salary: 1200 },
    });
  });

  it('includes the first and last day', () => {
    expect(service.filter({ startDate: '2026-01-01', endDate: '2026-01-31' })).toEqual({
      date: { $gte: new Date('2026-01-01T00:00:00Z'), $lte: new Date('2026-01-31T00:00:00Z') },
    });
  });

  it('searches the employee name and the description, as plain text', () => {
    const search = { $regex: 'a\\.b', $options: 'i' };
    expect(service.filter({ startDate: '2026-01-01', endDate: '2026-01-31', searchTerm: ' a.b ' })).toMatchObject({
      $or: [{ 'employee.name': search }, { description: search }],
    });
  });

  it('says when the payment to change or delete is missing', async () => {
    model.findByIdAndUpdate.mockReturnValue({ exec: () => Promise.resolve(null) });
    model.findByIdAndDelete.mockReturnValue({ exec: () => Promise.resolve(null) });
    const change = { date: '2026-01-31', amount: 1, type: PaymentTypeEnum.Bonus };
    await expect(service.update('x', change)).rejects.toThrow(NotFoundException);
    await expect(service.remove('x')).rejects.toThrow(NotFoundException);
  });

  it.each([
    ['2026-01-31', true],
    ['2026-02-31', false],
    ['2026-01-31T10:00:00Z', false],
    [undefined, false],
  ])('accepts only real days without a time: %s', (startDate, valid) => {
    const dto = plainToInstance(GetSalaryPaymentsFilterDto, { startDate, endDate: '2026-12-31' });
    expect(validateSync(dto)).toHaveLength(valid ? 0 : 1);
  });
});

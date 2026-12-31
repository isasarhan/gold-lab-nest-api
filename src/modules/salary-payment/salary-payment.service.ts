import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { IFilter } from 'src/common/types/filter';
import { NEWEST_FIRST } from 'src/common/utils/sort';
import { escapeRegex } from 'src/utils/escape-regex';
import { EmployeeService } from '../employee/employee.service';
import { CreateSalaryPaymentDto } from './dto/create.dto';
import { GetSalaryPaymentsFilterDto } from './dto/getAll.dto';
import { UpdateSalaryPaymentDto } from './dto/update.dto';
import { SalaryPayment } from './schema/salary-payment.schema';

@Injectable()
export class SalaryPaymentService {
  constructor(
    @InjectModel(SalaryPayment.name) private readonly model: Model<SalaryPayment>,
    private readonly employeeService: EmployeeService,
  ) {}

  async create({ employee: employeeId, date, ...rest }: CreateSalaryPaymentDto) {
    const { _id, name, salary } = await this.employeeService.findOne(employeeId);
    return this.model.create({ ...rest, date: new Date(date), employee: { _id, name, salary } });
  }

  filter({ startDate, endDate, employee, searchTerm }: GetSalaryPaymentsFilterDto): IFilter {
    const search = searchTerm?.trim() && { $regex: escapeRegex(searchTerm.trim()), $options: 'i' };
    return {
      // Payments are stored at midnight UTC, so $lte includes the end day.
      date: { $gte: new Date(startDate), $lte: new Date(endDate) },
      ...(employee && { 'employee._id': new Types.ObjectId(employee) }),
      ...(search && { $or: [{ 'employee.name': search }, { description: search }] }),
    };
  }

  async findAll(filters: IFilter, page: number = 1, limit: number = 20) {
    const [data, total] = await Promise.all([
      this.model
        .find(filters)
        // Many payments share a day: _id keeps their order the same on every page.
        .sort({ ...NEWEST_FIRST, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .exec(),
      this.model.countDocuments(filters),
    ]);

    return { data, total, page, pages: Math.ceil(total / limit) };
  }

  async update(id: string, { date, ...rest }: UpdateSalaryPaymentDto) {
    const payment = await this.model
      .findByIdAndUpdate(id, { ...rest, date: new Date(date) }, { new: true, runValidators: true })
      .exec();
    if (!payment) throw new NotFoundException('Salary payment not found');
    return payment;
  }

  async remove(id: string): Promise<void> {
    const payment = await this.model.findByIdAndDelete(id).exec();
    if (!payment) throw new NotFoundException('Salary payment not found');
  }
}

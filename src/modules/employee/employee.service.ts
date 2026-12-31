import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { escapeRegex } from 'src/utils/escape-regex';
import { Employee } from './schema/employee.schema';
import { CreateEmployeeDto } from './dto/create.dto';
import { UpdateEmployeeDto } from './dto/update.dto';
import { IFilter } from 'src/common/types/filter';
import { GetEmployeeFilterDto } from './dto/getAll.dto';
import { NEWEST_CREATED_FIRST } from 'src/common/utils/sort';
import { GoldMovement } from '../factory/schema/gold-movement.schema';

@Injectable()
export class EmployeeService {
  constructor(
    @InjectModel(Employee.name) private readonly model: Model<Employee>,
    @InjectModel(GoldMovement.name) private readonly movements: Model<GoldMovement>,
  ) { }

  async create(dto: CreateEmployeeDto) {
    const employee = new this.model(dto);
    return employee.save();
  }
  filter(args: GetEmployeeFilterDto): IFilter {
    return {
      ...args.name && { name: args.name },
      ...args.email && { email: args.email },
      ...args.phone && { phone: args.phone },
      ...args.section && { sections: args.section },
      ...args.active && { active: args.active === 'true' ? { $ne: false } : false },
      ...args.searchTerm && {
        $or: [
          { name: { $regex: escapeRegex(args.searchTerm), $options: 'i' } },
          { email: { $regex: escapeRegex(args.searchTerm), $options: 'i' } },
          { phone: { $regex: escapeRegex(args.searchTerm), $options: 'i' } },
        ],
      },
    }
  }
  async findAll(filters: IFilter, page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;

    const [events, total] = await Promise.all([
      this.model.find(filters).sort(NEWEST_CREATED_FIRST).skip(skip).limit(filters.pageSize || limit).exec(),
      this.model.countDocuments(filters),
    ]);

    return {
      data: events,
      total,
      page,
      pages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string) {
    const employee = await this.model.findById(id).exec();
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }
  async findByPhone(phone: string) {
    const employee = await this.model.findOne({ phone }).exec();
    if (!employee) throw new NotFoundException(`Employee not found with number ${phone}`);
    return employee;
  }

  async update(id: string, dto: UpdateEmployeeDto) {
    const employee = await this.model.findByIdAndUpdate(id, dto, { new: true }).exec();
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }

  async remove(id: string): Promise<void> {
    // The factory history has to keep saying who held the gold.
    const employee = new Types.ObjectId(id);
    if (await this.movements.exists({ $or: [{ 'from.employee': employee }, { 'to.employee': employee }] })) {
      throw new ConflictException({
        message: 'This employee has factory gold history. Mark them as inactive instead.',
        code: 'EMPLOYEE_HAS_GOLD_HISTORY',
      });
    }
    const result = await this.model.findByIdAndDelete(id).exec();
    if (!result) throw new NotFoundException('Employee not found');
  }
}

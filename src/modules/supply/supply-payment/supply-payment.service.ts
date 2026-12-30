import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { SupplyPayment } from './schema/supply-payment.schema';
import { escapeRegex } from 'src/utils/escape-regex';
import { Model, Types } from 'mongoose';
import { CreateSupplyPaymentDto } from './dto/create.dto';
import { UpdateSupplyPaymentDto } from './dto/update.dto';
import { IFilter } from 'src/common/types/filter';
import { GetPaymentsFilterDto } from './dto/getAll.dto';
import { SupplierService } from 'src/modules/supplier/supplier.service';
import { Karat } from 'src/modules/order/schema/order.schema';
import { NEWEST_FIRST } from 'src/common/utils/sort';

@Injectable()
export class SupplyPaymentService {
  constructor(@InjectModel(SupplyPayment.name) private readonly model: Model<SupplyPayment>,
    private supplierService: SupplierService,
  ) { }

  create(dto: CreateSupplyPaymentDto) {
    return this.model.create(dto);
  }
  async createMany(dto: CreateSupplyPaymentDto[]) {
    const supplies = dto.map((supply) => {
      return {
        ...supply,
        supplier: new Types.ObjectId(supply.supplier),
      };
    });
    const addedPayments = await this.model.insertMany(supplies);
    // One at a time: updateBalance reads then writes, so parallel updates to a supplier would overwrite each other.
    for (const payment of addedPayments) {
      const karat = payment.karat || 995
      await this.supplierService.updateBalance(payment.supplier.toString(),
        -(payment?.weight! * karat) / 995, -(payment?.cash || 0))
    }

    return addedPayments
  }
  filter(args: GetPaymentsFilterDto): IFilter {
    return {
      ...args.supplier && { supplier: new Types.ObjectId(args.supplier) },
      ...args.startDate && args.endDate && { date: { $gte: new Date(args.startDate), $lt: new Date(args.endDate) } },
      ...args.searchTerm && {
        $or: [
          { invoiceNb: { $regex: escapeRegex(args.searchTerm), $options: 'i' } },
        ],
      },
    }
  }

  async findAll(filters: IFilter, page: number = 1, limit: number = 20) {
    const finalLimit = filters.pageSize || limit;

    const skip = (page - 1) * finalLimit;

    const [payments, total] = await Promise.all([
      this.model.find(filters).sort(NEWEST_FIRST).skip(skip).limit(finalLimit).populate('supplier').exec(),
      this.model.countDocuments(filters),
    ]);

    return {
      data: payments,
      total,
      page,
      pages: Math.ceil(total / finalLimit),
    };
  }

  findOne(id: string) {
    return this.model.findById(id).populate('supplier');
  }

  async update(id: string, dto: UpdateSupplyPaymentDto) {
    const updated = await this.model.findByIdAndUpdate(id, dto, { new: true });
    if (!updated) throw new NotFoundException('Supply payment not found');
    return updated;
  }

  async remove(id: string) {
     const payment = await this.model.findById(id)
    if (!payment) throw new NotFoundException('Supply not found');
    
    const karat = payment.karat
    await this.supplierService.updateBalance(payment.supplier.toString(),
          (payment?.weight! * karat) / 995, (payment.cash))
          
    return await this.model.findByIdAndDelete(id);

  }
}

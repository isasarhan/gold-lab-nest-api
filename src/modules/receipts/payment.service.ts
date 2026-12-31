import { HttpException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Payment } from './schema/customer-payment.schema';
import { escapeRegex } from 'src/utils/escape-regex';
import { Connection, Model, Types } from 'mongoose';
import { CreateCustomerPaymentDto } from './dto/create.dto';
import { UpdateCustomerPaymentDto } from './dto/update.dto';
import { GetPaymentsFilterDto } from './dto/getAll.dto';
import { IFilter } from 'src/common/types/filter';
import { BalanceService } from 'src/modules/balance/balance.service';
import { NEWEST_FIRST } from 'src/common/utils/sort';

@Injectable()
export class CustomerPaymentService {
  constructor(
    @InjectModel(Payment.name)
    private model: Model<Payment>,
    private balanceService: BalanceService,
    @InjectConnection() private connection: Connection,
  ) { }

  create(dto: CreateCustomerPaymentDto) {
    return this.model.create(dto);
  }

  parseWeight(weight: number=0, karat: number=995) {
    if (karat === 995) return weight
    return ((weight * karat) / 1000)
  }
  // Inserts the receipts and lowers each customer's balance in one transaction,
  // so a failed balance update never leaves saved receipts behind.
  async createMany(dto: CreateCustomerPaymentDto[]) {
    const payments = dto.map((payment) => ({
      ...payment,
      customer: new Types.ObjectId(payment.customer),
    }));

    // One balance update per customer with the summed gold / cash.
    const totals = new Map<string, { gold: number; cash: number }>();
    for (const payment of payments) {
      const key = payment.customer.toString();
      const current = totals.get(key) ?? { gold: 0, cash: 0 };
      current.gold += this.parseWeight(payment.weight, payment.karat);
      current.cash += payment.cash ?? 0;
      totals.set(key, current);
    }

    const session = await this.connection.startSession();
    try {
      let addedPayments: any[] = [];
      await session.withTransaction(async () => {
        addedPayments = await this.model.insertMany(payments, { session });
        for (const [customer, { gold, cash }] of totals) {
          await this.balanceService.updateByCustomer(customer, -gold, -cash, session);
        }
      });
      return addedPayments;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('Failed to create receipts', { cause: error });
    } finally {
      await session.endSession();
    }
  }

  filter(args: GetPaymentsFilterDto): IFilter {
    return {
      ...args.customer && { customer: new Types.ObjectId(args.customer) },
      ...args.invoiceNb && { invoiceNb: args.invoiceNb },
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

    const [receipts, total] = await Promise.all([
      this.model
        .find(filters)
        // Many records share a day: _id keeps their order the same on every page.
        .sort({ ...NEWEST_FIRST, _id: -1 })
        .skip(skip)
        .limit(finalLimit)
        .populate('customer')
        .exec(),
      this.model.countDocuments(filters),
    ]);

    return {
      data: receipts,
      total,
      page,
      pages: Math.ceil(total / finalLimit),
    };
  }


  findOne(id: string) {
    return this.model.findById(id).populate('customer');
  }

  async update(id: string, dto: UpdateCustomerPaymentDto) {
    const updated = await this.model.findByIdAndUpdate(id, dto, { new: true });
    if (!updated) throw new NotFoundException('Customer Payment not found');
    return updated;
  }

  async remove(id: string) {
    const receipt = await this.model.findById(id)
    if (!receipt)
      throw new NotFoundException('receipt not found!')
    await this.balanceService.updateByCustomer(receipt.customer.toString(), this.parseWeight(receipt?.weight! , receipt.karat!), receipt.cash!)
    return await this.model.findByIdAndDelete(id);
  }

  async aggregateKaserGoldRevenue(customerId: string | null, year: number) {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year + 1, 0, 1));
    const match: any = {
      date: {
        $gte: start,
        $lt: end,
      },
    };
    if (customerId) {
      match.customer = new Types.ObjectId(customerId);
    }

    return this.model.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $month: "$date" },
          totalCash: { $sum: "$cash" },
          totalWeight18k: {
            $sum: {
              $cond: [{ $eq: ["$karat", 740] }, "$weight", 0],
            },
          },
          totalWeight21k: {
            $sum: {
              $cond: [
                { $or: [{ $eq: ["$karat", 865] }, { $eq: ["$karat", 860] }] },
                "$weight",
                0,
              ],
            },
          },
          totalWeight995: {
            $sum: {
              $cond: [{ $eq: ["$karat", 995] }, "$weight", 0],
            },
          },
          totalWeight999: {
            $sum: {
              $cond: [{ $eq: ["$karat", 999.9] }, "$weight", 0],
            },
          },
        },
      },
      {
        $project: {
          _id: 1,
          totalCash: 1,
          totalWeight18k: 1,
          totalWeight21k: 1,
          totalWeight995: 1,
          totalWeight999: 1,
        },
      },
      { $sort: { _id: 1 } },
    ]);
  }

}

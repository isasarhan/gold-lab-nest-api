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
import { RECEIPT_GOLD, receiptGold } from 'src/utils/gold';
import { SHOP_TIME_ZONE, shopYearRange } from 'src/utils/date-utilities';

/** Scrap is often a little under its standard karat. Any other karat is counted as "other". */
const RECEIPT_KARAT_GROUPS = { k18: [740, 750], k21: [860, 865, 875], k995: [995], k999: [999.9] };

@Injectable()
export class CustomerPaymentService {
  constructor(
    @InjectModel(Payment.name)
    private model: Model<Payment>,
    private balanceService: BalanceService,
    @InjectConnection() private connection: Connection,
  ) { }

  async create(dto: CreateCustomerPaymentDto) {
    const [receipt] = await this.createMany([dto]);
    return receipt;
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
      current.gold += receiptGold(payment.weight, payment.karat);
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

  /** Puts back what the receipt took off the balance, then takes off the new amounts. */
  async update(id: string, dto: UpdateCustomerPaymentDto) {
    const { customer, ...rest } = dto;
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(async () => {
        const before = await this.model.findById(id).session(session);
        if (!before) throw new NotFoundException('Customer Payment not found');

        const { weight = before.weight, karat = before.karat, cash = before.cash } = rest;
        const newCustomer = customer ?? before.customer.toString();

        await this.balanceService.updateByCustomer(before.customer.toString(), receiptGold(before.weight, before.karat), before.cash ?? 0, session);
        await this.balanceService.updateByCustomer(newCustomer, -receiptGold(weight, karat), -(cash ?? 0), session);
        return this.model.findByIdAndUpdate(
          id,
          { ...rest, customer: new Types.ObjectId(newCustomer) },
          { new: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
  }

  async remove(id: string) {
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(async () => {
        const receipt = await this.model.findByIdAndDelete(id, { session });
        if (!receipt) throw new NotFoundException('receipt not found!');
        await this.balanceService.updateByCustomer(receipt.customer.toString(), receiptGold(receipt.weight, receipt.karat), receipt.cash ?? 0, session);
        return receipt;
      });
    } finally {
      await session.endSession();
    }
  }

  async aggregateKaserGoldRevenue(customerId: string | null, year: number) {
    const { start, end } = shopYearRange(year);
    const match: any = {
      date: {
        $gte: start,
        $lt: end,
      },
    };
    if (customerId) {
      match.customer = new Types.ObjectId(customerId);
    }

    const karat = { $ifNull: ['$karat', 995] };
    const weightWhen = (condition: object) => ({ $sum: { $cond: [condition, '$weight', 0] } });
    const { k18, k21, k995, k999 } = RECEIPT_KARAT_GROUPS;

    return this.model.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $month: { date: '$date', timezone: SHOP_TIME_ZONE } },
          totalCash: { $sum: '$cash' },
          totalGold: { $sum: RECEIPT_GOLD },
          totalWeight18k: weightWhen({ $in: [karat, k18] }),
          totalWeight21k: weightWhen({ $in: [karat, k21] }),
          totalWeight995: weightWhen({ $in: [karat, k995] }),
          totalWeight999: weightWhen({ $in: [karat, k999] }),
          totalWeightOther: weightWhen({ $not: [{ $in: [karat, [...k18, ...k21, ...k995, ...k999]] }] }),
        },
      },
      { $sort: { _id: 1 } },
    ]);
  }

}

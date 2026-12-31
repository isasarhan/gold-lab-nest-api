import { ValidationPipe } from '@nestjs/common';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { Karat } from '../order/schema/order.schema';
import { InvoiceService } from '../invoice/invoice.service';
import { OrderService } from '../order/order.service';
import { CustomerPaymentService } from '../receipts/payment.service';
import { CustomerService } from '../customer/customer.service';
import { BalanceService } from '../balance/balance.service';
import { AnalyticModule } from './analytic.module';
import { AnalyticService } from './analytic.service';
import { GetCustomerAnalyticsDto } from './dto/get-customer-analytics.dto';

jest.setTimeout(60_000);

/** Runs on a real database, because it checks aggregations and transactions. */
describe('Customer gold and charts', () => {
  let mongo: MongoMemoryReplSet;
  let module: TestingModule;
  let db: Connection;
  let invoices: InvoiceService;
  let orders: OrderService;
  let receipts: CustomerPaymentService;
  let balances: BalanceService;
  let analytics: AnalyticService;
  let customer: string;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    module = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongo.getUri('test')), AnalyticModule],
    }).compile();
    db = module.get(getConnectionToken());
    await Promise.all(Object.values(db.models).map((model) => model.createCollection()));
    invoices = module.get(InvoiceService, { strict: false });
    orders = module.get(OrderService, { strict: false });
    receipts = module.get(CustomerPaymentService, { strict: false });
    balances = module.get(BalanceService, { strict: false });
    analytics = module.get(AnalyticService);
  });

  afterAll(async () => {
    await module?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    const created = await module.get(CustomerService, { strict: false }).create({ name: 'Test' } as any);
    customer = created._id.toString();
  });

  const balance = async () => {
    const { gold, cash } = (await balances.findByCustomer(customer))!;
    return { gold: Number(gold.toFixed(6)), cash: Number(cash.toFixed(6)) };
  };
  const line = (weight: number, karat: Karat) => ({ customer, weight, karat, perGram: 2, perItem: 0, quantity: 1 }) as any;
  const addInvoice = (date: string, ...lines: any[]) =>
    invoices.create({ customer, invoiceNb: '1', date, orders: lines.map((order) => ({ ...order, date })) } as any);
  const addReceipt = (receipt: object) => receipts.createMany([{ customer, ...receipt } as any]);
  const customerId = () => new Types.ObjectId(customer);

  it('converts the gold and moves the balance by it', async () => {
    await addInvoice('2026-05-10', line(100, Karat.K24));
    expect(await balance()).toEqual({ gold: 100, cash: 200 });

    const [paid] = await addReceipt({ weight: 31.1, karat: 999.9, cash: 50 });
    expect((await balance()).gold).toBeCloseTo(68.7468, 4);

    await receipts.remove(paid._id.toString());
    expect(await balance()).toEqual({ gold: 100, cash: 200 });
  });

  it('takes one deleted line off the balance', async () => {
    const invoice = await addInvoice('2026-05-10', line(100, Karat.K21), line(10, Karat.K18));
    await orders.remove(invoice.orders[0].toString(), invoice._id.toString());
    expect((await balance()).gold).toBeCloseTo((10 * 750) / 995, 5);
  });

  it('moves the balance by the difference when a receipt is edited', async () => {
    const [paid] = await addReceipt({ weight: 10, karat: 995, cash: 100 });
    await receipts.update(paid._id.toString(), { weight: 100, karat: 740 });
    expect(await balance()).toEqual({ gold: -74, cash: -100 });
  });

  it('moves a receipt to another customer', async () => {
    const [paid] = await addReceipt({ weight: 10, karat: 995, cash: 100 });
    const first = customer;
    customer = (await module.get(CustomerService, { strict: false }).create({ name: 'Other' } as any))._id.toString();
    await receipts.update(paid._id.toString(), { customer });
    expect(await balance()).toEqual({ gold: -10, cash: -100 });
    customer = first;
    expect(await balance()).toEqual({ gold: 0, cash: 0 });
  });

  it('leaves the receipt when the balance cannot be changed', async () => {
    const [paid] = await addReceipt({ weight: 10, karat: 995 });
    await db.collection('balances').deleteOne({ customer: customerId() });
    await expect(receipts.remove(paid._id.toString())).rejects.toThrow('Balance not found');
    await expect(receipts.update(paid._id.toString(), { cash: 5 })).rejects.toThrow('Balance not found');
    expect(await receipts.findOne(paid._id.toString())).toMatchObject({ weight: 10, cash: 0 });
  });

  it('counts every receipt karat', async () => {
    for (const [weight, karat] of [[1, 740], [2, 750], [3, 860], [4, 865], [5, 875], [6, 995], [7, 999.9], [8, 585]]) {
      await addReceipt({ weight, karat, date: '2026-03-10' });
    }
    const march = (await analytics.getKaserGoldRevenue(customer, 2026))[2];
    expect(march).toMatchObject({
      totalWeight18k: 3, totalWeight21k: 12, totalWeight995: 6, totalWeight999: 7, totalWeightOther: 8,
    });
    expect(march.totalGold).toBeCloseTo(-(await balance()).gold, 5);
  });

  it('keeps years apart, with the year as the web app sends it', async () => {
    await addInvoice('2026-05-10', line(10, Karat.K18));
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const args = await pipe.transform({ customerId: customer, year: '2025' }, { type: 'query', metatype: GetCustomerAnalyticsDto });
    const months = await analytics.getTotalYearRevenue(args.customerId, args.year);
    expect(months.every(({ totalWeight }) => totalWeight === 0)).toBe(true);
  });

  it('uses the workshop day at the edges of a month and a year', async () => {
    // Midnight in Beirut on 1 December and 1 January.
    await addInvoice('2026-11-30T22:00:00.000Z', line(10, Karat.K18));
    await addInvoice('2026-12-31T22:00:00.000Z', line(20, Karat.K18));
    const cash = async (year: number) => (await analytics.getTotalYearRevenue(customer, year)).map(({ totalCash }) => totalCash);
    expect((await cash(2026)).slice(10)).toEqual([0, 20]);
    expect((await cash(2027))[0]).toBe(40);

    const december = await analytics.getCustomerOrderTypeBreakdown({ customerId: customer, year: 2026, month: 12 });
    expect(december.reduce((sum, { totalWeight }) => sum + totalWeight, 0)).toBe(10);
  });
});

/**
 * Seed script — populates the database with demo data.
 * Run with: npm run seed
 */
import mongoose, { Types } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { FactoryModule } from './modules/factory/factory.module';
import { MovementService } from './modules/factory/movement.service';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

// ── Enums (inlined to avoid NestJS module resolution) ────────────────────────

enum Role { Admin = 'admin', Manager = 'manager', Moderator = 'moderator', User = 'user' }
enum CustomerType { Individual = 'individual', Wholesaler = 'wholesaler', Retailer = 'retailer', Distributor = 'distributor', Reseller = 'reseller', Corporate = 'corporate', Government = 'government' }
enum Karat { K18 = '18K', K21 = '21K', K24 = '24K' }
enum ItemType { Gormet = 'gormet', LAZER = 'lazer', Boul = 'boul', Lock = 'lock', Stamp = 'stamp', Ramle = 'ramle', Forza = 'forza', WeddingRing = 'wedding ring', Ring = 'ring', Bracelet = 'bracelet', Necklace = 'necklace', Bangle = 'bangle', Other = 'other' }
enum Currency { Usd = 'USD', Lbp = 'LBP', Eur = 'EUR', Other = 'OTHER' }
enum Sector { Inventory = 'inventory', Melting = 'melting', Table = 'table', Pull = 'pull', Saw = 'saw', Delivery = 'delivery', Setting = 'setting' }
enum PaymentTypeEnum { Bonus = 'bonus', Advance = 'advance', Overtime = 'overtime', Commission = 'commission', Monthly = 'monthly' }
enum ExpenseType { OneTime = 'one-time', Monthly = 'monthly' }

// ── Schemas ───────────────────────────────────────────────────────────────────

const UserSchema = new mongoose.Schema({
  username: String, name: String, email: { type: String, unique: true },
  password: String, phone: String, isSuperAdmin: Boolean, profileUrl: String,
  role: { type: String, enum: Object.values(Role), default: Role.User },
  isApproved: { type: Boolean, default: false },
});

const CustomerSchema = new mongoose.Schema({
  name: String, email: String, phone: String, location: String,
  type: { type: String, enum: Object.values(CustomerType), default: CustomerType.Retailer },
});

const EmployeeSchema = new mongoose.Schema({ name: String, position: String, phone: String, email: String, salary: Number, sections: [String], active: Boolean }, { timestamps: true });

const SupplierSchema = new mongoose.Schema({ name: String, weight: { type: Number, default: 0 }, silver: { type: Number, default: 0 }, cash: { type: Number, default: 0 }, phone: String, description: String }, { timestamps: true });

const InventorySchema = new mongoose.Schema({ name: { type: String, unique: true }, weight: { type: Number, default: 0 }, cash: { type: Number, default: 0 } });

const OrderSchema = new mongoose.Schema({
  customer: { type: Types.ObjectId, ref: 'Customer' }, weight: Number, karat: { type: String, enum: Object.values(Karat), default: Karat.K18 },
  perGram: Number, perItem: Number, invoiceNb: String, type: { type: String, enum: Object.values(ItemType), default: ItemType.Other },
  quantity: { type: Number, default: 1 }, description: String, date: { type: Date, default: Date.now },
}, { timestamps: true });

const InvoiceSchema = new mongoose.Schema({
  invoiceNb: String, customer: { type: Types.ObjectId, ref: 'Customer' },
  orders: [{ type: Types.ObjectId, ref: 'Order' }], totalWeight: Number, totalCash: Number, date: { type: Date, default: Date.now },
}, { timestamps: true });

const PaymentSchema = new mongoose.Schema({
  customer: { type: Types.ObjectId, ref: 'Customer' }, invoiceNb: String, date: { type: Date, default: Date.now },
  weight: Number, karat: Number, cash: Number,
  currency: { type: String, enum: Object.values(Currency), default: Currency.Usd }, description: String,
}, { timestamps: true });

const SupplySchema = new mongoose.Schema({
  supplier: { type: Types.ObjectId, ref: 'Supplier' }, weight: Number, karat: { type: String, enum: Object.values(Karat), default: Karat.K18 },
  perGram: Number, date: { type: Date, default: Date.now }, description: String, invoiceNb: String,
  type: { type: String, enum: Object.values(ItemType), default: ItemType.Other },
}, { timestamps: true });

const SupplyPaymentSchema = new mongoose.Schema({
  supplier: { type: Types.ObjectId, ref: 'Supplier' }, invoiceNb: String, date: { type: Date, default: Date.now },
  weight: Number, karat: Number, cash: Number,
  currency: { type: String, enum: Object.values(Currency), default: Currency.Usd }, description: String,
}, { timestamps: true });

const BalanceSchema = new mongoose.Schema({ customer: { type: Types.ObjectId, ref: 'Customer' }, gold: { type: Number, default: 0 }, cash: { type: Number, default: 0 } }, { timestamps: true });

const EmployeeAttendanceSchema = new mongoose.Schema({ employee: { type: Types.ObjectId, ref: 'Employee' }, arrival: Date, departure: Date }, { timestamps: true });

const SalaryPaymentSchema = new mongoose.Schema({
  employee: { _id: { type: Types.ObjectId, ref: 'Employee' }, name: String, salary: Number },
  date: Date, amount: Number, type: { type: String, enum: Object.values(PaymentTypeEnum), default: PaymentTypeEnum.Monthly }, description: String,
}, { timestamps: true });

const DailyWorkflowSchema = new mongoose.Schema({
  date: { type: Date, default: Date.now },
  reports: [{ from: { type: String, enum: Object.values(Sector) }, to: { type: String, enum: Object.values(Sector) }, karat: { type: String, enum: Object.values(Karat) }, weight: Number, quantity: Number, description: String }],
  balances: [{ sector: { type: String, enum: Object.values(Sector) }, weight: Number, quantity: Number, karat: { type: String, enum: Object.values(Karat) } }],
});

const ExpenseCategorySchema = new mongoose.Schema({ name: String }, { timestamps: true });

const ExpenseSchema = new mongoose.Schema({
  amount: Number, description: String, date: Date, category: { type: Types.ObjectId, ref: 'ExpenseCategory' },
  type: { type: String, enum: Object.values(ExpenseType), default: ExpenseType.OneTime },
}, { timestamps: true });

// ── Factory ───────────────────────────────────────────────────────────────────

/** Uses the API's own services, so the demo entries follow the same rules as real ones. */
async function seedFactory(workers: Record<'rami' | 'lara' | 'karim', string>) {
  console.log('Seeding factory gold...');
  const { db } = mongoose.connection;
  for (const name of ['goldmovements', 'goldbalances', 'melts', 'closings', 'factorylines', 'factorysections', 'factorysettings']) {
    await db!.collection(name).deleteMany({});
  }

  @Module({ imports: [MongooseModule.forRoot(process.env.DATABASE_HOST!), FactoryModule] })
  class FactorySeedModule {}
  // Starting it also adds the default lines, sections and settings.
  const app = await NestFactory.createApplicationContext(FactorySeedModule, { logger: ['error'] });
  const service = app.get(MovementService);

  const place = (text: string) => {
    const [section, name] = text.split('/');
    return { section, employee: workers[name as keyof typeof workers] };
  };
  const start = Date.now() - 6 * 3_600_000;
  const gold = { line: 'wedding', karatGroup: Karat.K18 as any, color: 'yellow' };
  const rings = { form: 'rings', count: 100, batchNo: 'W-101' };
  await service.open({
    requestId: randomUUID(),
    date: new Date(start - 86_400_000),
    items: [
      { ...gold, to: place('vault'), weight: 850, form: 'metal' },
      { ...gold, to: place('vault'), weight: 120, form: 'metal', karatGroup: Karat.K21 as any },
      { ...gold, to: place('vault'), weight: 200, form: 'metal', karatGroup: Karat.K24 as any, color: undefined },
      { ...gold, to: place('finished'), weight: 260, form: 'rings', count: 52 },
    ],
  }, null);

  const day: [string, string, number, object][] = [
    ['vault', 'rolling/rami', 520, { form: 'metal' }],
    ['rolling/rami', 'bench/rami', 519, { form: 'metal' }],
    ['bench/rami', 'engraving/lara', 505, rings],
    ['bench/rami', 'vault', 13, { form: 'filings' }],
    ['engraving/lara', 'setting/karim', 500, rings],
    ['vault', 'setting/karim', 10, { form: 'solder' }],
    ['receiving', 'vault', 5, { form: 'stones', color: undefined }],
    ['vault', 'setting/karim', 5, { form: 'stones', color: undefined }],
    ['setting/karim', 'polishing/lara', 304, { ...rings, count: 60 }],
    ['polishing/lara', 'finished', 151.8, { ...rings, count: 30 }],
  ];
  for (const [index, [from, to, weight, more]] of day.entries()) {
    const date = new Date(start + index * 1_800_000);
    await service.create({ ...gold, ...more, requestId: randomUUID(), from: place(from), to: place(to), weight, date } as any, null);
  }
  await app.close();
}

// ── Models ────────────────────────────────────────────────────────────────────

const User = mongoose.model('User', UserSchema);
const Customer = mongoose.model('Customer', CustomerSchema);
const Employee = mongoose.model('Employee', EmployeeSchema);
const Supplier = mongoose.model('Supplier', SupplierSchema);
const Inventory = mongoose.model('Inventory', InventorySchema);
const Order = mongoose.model('Order', OrderSchema);
const Invoice = mongoose.model('Invoice', InvoiceSchema);
const Payment = mongoose.model('Payment', PaymentSchema);
const Supply = mongoose.model('Supply', SupplySchema);
const SupplyPayment = mongoose.model('SupplyPayment', SupplyPaymentSchema);
const Balance = mongoose.model('Balance', BalanceSchema);
const EmployeeAttendance = mongoose.model('EmployeeAttendance', EmployeeAttendanceSchema);
const SalaryPayment = mongoose.model('SalaryPayment', SalaryPaymentSchema);
const DailyWorkflow = mongoose.model('DailyWorkflow', DailyWorkflowSchema);
const ExpenseCategory = mongoose.model('ExpenseCategory', ExpenseCategorySchema);
const Expense = mongoose.model('Expense', ExpenseSchema);

// ── Helpers ───────────────────────────────────────────────────────────────────

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

/** A local calendar day as midnight UTC, the way the API stores days without a time. */
function toDay(d: Date) {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

/** A day of this month (0) or an earlier one, but never in the future, so the current month always has data. */
function dayOfMonth(monthsAgo: number, dayNumber: number) {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth() - monthsAgo, dayNumber);
  return toDay(day > now ? now : day);
}

// Same math as the API, so the seeded totals and balances add up on screen:
// invoiceGold and receiptGold in utils/gold.ts.
const invoiceKarat = (karat: Karat) => ({ [Karat.K18]: 750, [Karat.K21]: 875, [Karat.K24]: 995 })[karat];
const receiptGold = (weight: number, karat: number) => (karat === 995 ? weight : (weight * karat) / (karat === 999.9 ? 995 : 1000));

interface SeedLine { weight: number; karat: Karat; perGram: number; perItem: number; type: ItemType; quantity: number; description: string }
interface SeedInvoice { customer: Types.ObjectId; daysAgo: number; lines: SeedLine[] }
interface SeedReceipt { customer: Types.ObjectId; invoiceNb: string; date: Date; weight: number; karat: number; cash: number; currency: Currency; description: string }

const invoiceNumber = (index: number) => `INV-${String(index + 1).padStart(3, '0')}`;

// ── Main seed ─────────────────────────────────────────────────────────────────

async function seed() {
  const uri = process.env.DATABASE_HOST;
  if (!uri) throw new Error('DATABASE_HOST is not set in .env');

  console.log('Connecting to MongoDB...');
  await mongoose.connect(uri);
  console.log('Connected.\n');

  // Clear all collections
  console.log('Clearing existing data...');
  await Promise.all([
    User.deleteMany({}), Customer.deleteMany({}), Employee.deleteMany({}),
    Supplier.deleteMany({}), Inventory.deleteMany({}), Order.deleteMany({}),
    Invoice.deleteMany({}), Payment.deleteMany({}), Supply.deleteMany({}),
    SupplyPayment.deleteMany({}), Balance.deleteMany({}),
    EmployeeAttendance.deleteMany({}), SalaryPayment.deleteMany({}),
    DailyWorkflow.deleteMany({}), Expense.deleteMany({}), ExpenseCategory.deleteMany({}),
  ]);
  console.log('Done.\n');

  // ── Users ──────────────────────────────────────────────────────────────────
  console.log('Seeding users...');
  const salt = await bcrypt.genSalt(10);
  await User.insertMany([
    { username: 'admin', name: 'Admin User', email: 'admin@goldlab.com', password: await bcrypt.hash('Admin@123', salt), role: Role.Admin, isApproved: true, isSuperAdmin: true },
    { username: 'manager1', name: 'Sara Khalil', email: 'sara@goldlab.com', password: await bcrypt.hash('Manager@123', salt), role: Role.Manager, isApproved: true },
    { username: 'user1', name: 'Ali Hassan', email: 'ali@goldlab.com', password: await bcrypt.hash('User@123', salt), role: Role.User, isApproved: true },
    // Read-only: sees every list, but only the view icon.
    { username: 'moderator1', name: 'Dana Aoun', email: 'dana@goldlab.com', password: await bcrypt.hash('Moderator@123', salt), role: Role.Moderator, isApproved: true },
    // Waiting for an admin to approve them in the users list.
    { username: 'newuser', name: 'Omar Zein', email: 'omar@goldlab.com', password: await bcrypt.hash('User@123', salt), role: Role.User, isApproved: false },
  ]);

  // ── Customers ──────────────────────────────────────────────────────────────
  console.log('Seeding customers...');
  const moreCustomers: [string, string, CustomerType][] = [
    ['Cedar Gems', 'Beirut', CustomerType.Reseller],
    ['Ministry of Culture', 'Beirut', CustomerType.Government],
    ['Layal Jewels', 'Tyre', CustomerType.Retailer],
    ['Bekaa Gold House', 'Zahle', CustomerType.Wholesaler],
    ['Samir Khoury', 'Byblos', CustomerType.Individual],
    ['Royal Bangles', 'Tripoli', CustomerType.Retailer],
    ['Phoenicia Trading', 'Beirut', CustomerType.Distributor],
    ['Joelle Maalouf', 'Jounieh', CustomerType.Individual],
    ['Golden Souk', 'Sidon', CustomerType.Reseller],
    ['Orient Jewellers', 'Beirut', CustomerType.Wholesaler],
    ['Tannous Brothers', 'Batroun', CustomerType.Corporate],
    ['Mira Design Studio', 'Beirut', CustomerType.Retailer],
    ['Jabal Gold', 'Aley', CustomerType.Reseller],
    ['Nader & Partners', 'Beirut', CustomerType.Corporate],
    ['Rima Chahine', 'Nabatieh', CustomerType.Individual],
    ['Coastline Jewellery', 'Byblos', CustomerType.Retailer],
    ['Unity Exports', 'Tripoli', CustomerType.Distributor],
    ['Star of Zahle', 'Zahle', CustomerType.Retailer],
    ['Amal Haddad', 'Baalbek', CustomerType.Individual],
    ['Prestige Rings', 'Jounieh', CustomerType.Wholesaler],
  ];
  const customers = await Customer.insertMany([
    { name: 'Nour Jewellery', email: 'nour@example.com', phone: '+961 70 111 222', location: 'Beirut', type: CustomerType.Retailer },
    { name: 'Gold Palace LLC', email: 'info@goldpalace.com', phone: '+961 3 444 555', location: 'Tripoli', type: CustomerType.Wholesaler },
    { name: 'Hana Boutique', email: 'hana@boutique.com', phone: '+961 76 888 999', location: 'Sidon', type: CustomerType.Individual },
    { name: 'Al-Nour Trading', email: 'alnour@trading.com', phone: '+961 1 234 567', location: 'Jounieh', type: CustomerType.Distributor },
    { name: 'Farid & Sons', email: 'farid@sons.com', phone: '+961 3 987 654', location: 'Zahle', type: CustomerType.Corporate },
    // Enough for a second page (20 per page).
    ...moreCustomers.map(([name, location, type], i) => ({
      name, location, type,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
      phone: `+961 71 200 ${300 + i}`,
    })),
  ]);
  const [cNour, cPalace, cHana, cAlNour, cFarid] = customers;

  // ── Employees ──────────────────────────────────────────────────────────────
  console.log('Seeding employees...');
  const employees = await Employee.insertMany([
    { name: 'Rami Saleh', position: 'Goldsmith', phone: '+961 70 100 200', email: 'rami@goldlab.com', salary: 1200, sections: ['rolling', 'bench'], active: true },
    { name: 'Lara Nassar', position: 'Polisher', phone: '+961 71 300 400', email: 'lara@goldlab.com', salary: 900, sections: ['engraving', 'polishing'], active: true },
    { name: 'Karim Mansour', position: 'Setter', phone: '+961 3 500 600', email: 'karim@goldlab.com', salary: 1100, sections: ['setting'], active: true },
    { name: 'Maya Haddad', position: 'Sales', phone: '+961 76 700 800', email: 'maya@goldlab.com', salary: 1000, sections: [], active: true },
  ]);
  const [eRami, eLara, eKarim, eMaya] = employees;

  // ── Suppliers ──────────────────────────────────────────────────────────────
  console.log('Seeding suppliers...');
  const suppliers = await Supplier.insertMany([
    { name: 'Al-Masraf Gold Co.', weight: 500, silver: 50, cash: 12000, phone: '+961 1 555 666', description: 'Main gold bullion supplier' },
    { name: 'Beirut Refinery', weight: 200, silver: 100, cash: 5000, phone: '+961 3 777 888', description: 'Refined gold and silver' },
    { name: 'Swiss Import Ltd.', weight: 300, silver: 0, cash: 20000, phone: '+961 1 999 000', description: 'Imported Swiss gold bars' },
  ]);
  const [sMasraf, sBeirut, sSwiss] = suppliers;

  // ── Inventory ─────────────────────────────────────────────────────────────
  console.log('Seeding inventory...');
  await Inventory.insertMany([
    { name: '18K Gold Stock', weight: 1250.5, cash: 0 },
    { name: '21K Gold Stock', weight: 430.2, cash: 0 },
    { name: '24K Gold Stock', weight: 180.0, cash: 0 },
    { name: 'Cash Register', weight: 0, cash: 35000 },
    { name: 'Silver Stock', weight: 620.0, cash: 0 },
  ]);

  // ── Orders and invoices ───────────────────────────────────────────────────
  console.log('Seeding orders and invoices...');
  const line = (type: ItemType, karat: Karat, weight: number, perGram: number, quantity: number, description: string, perItem = 0): SeedLine =>
    ({ type, karat, weight, perGram, quantity, description, perItem });

  const invoiceSpecs: SeedInvoice[] = [
    { customer: cNour._id, daysAgo: 30, lines: [
      line(ItemType.Necklace, Karat.K18, 12.5, 55, 2, '18K necklace set'),
      line(ItemType.Bracelet, Karat.K18, 8.2, 55, 3, '18K bracelet'),
    ] },
    { customer: cPalace._id, daysAgo: 20, lines: [line(ItemType.Ring, Karat.K21, 45, 60, 10, '21K rings bulk')] },
    { customer: cHana._id, daysAgo: 15, lines: [line(ItemType.WeddingRing, Karat.K18, 5.5, 0, 2, 'Wedding bands', 280)] },
    { customer: cAlNour._id, daysAgo: 10, lines: [line(ItemType.Gormet, Karat.K24, 30, 75, 5, '24K gormet chain')] },
    { customer: cFarid._id, daysAgo: 5, lines: [line(ItemType.Bangle, Karat.K21, 18, 60, 4, '21K bangle set')] },
    { customer: cPalace._id, daysAgo: 3, lines: [line(ItemType.Forza, Karat.K18, 22, 55, 6, 'Forza chain 18K')] },
  ];
  // Two older invoices per customer, spread over three months: several pages for the list of all customers.
  const itemTypes = Object.values(ItemType);
  for (let i = 0; i < customers.length * 2; i++) {
    const karat = i % 3 === 0 ? Karat.K21 : Karat.K18;
    const type = itemTypes[i % itemTypes.length];
    const lines = [line(type, karat, 6 + (i % 9) * 2.5, karat === Karat.K21 ? 60 : 55, 1 + (i % 4), `${karat} ${type}`)];
    if (i % 4 === 0) lines.push(line(ItemType.Stamp, Karat.K18, 1.5, 0, 3, 'Stamped pieces', 12));
    invoiceSpecs.push({ customer: customers[i % customers.length]._id, daysAgo: 32 + i, lines });
  }

  const balances = new Map<string, { gold: number; cash: number }>(
    customers.map((customer) => [customer._id.toString(), { gold: 0, cash: 0 }]),
  );
  const addToBalance = (customer: Types.ObjectId, gold: number, cash: number) => {
    const balance = balances.get(customer.toString())!;
    balance.gold += gold;
    balance.cash += cash;
  };

  const invoices: any[] = [];
  const allOrders: any[] = [];
  invoiceSpecs.forEach(({ customer, daysAgo: age, lines }, index) => {
    const header = { customer, invoiceNb: invoiceNumber(index), date: daysAgo(age) };
    const orders = lines.map((order) => ({ _id: new Types.ObjectId(), ...order, ...header }));
    const totalWeight = lines.reduce((sum, { weight, karat }) => sum + (weight * invoiceKarat(karat)) / 995, 0);
    const totalCash = lines.reduce((sum, { weight, perGram, perItem, quantity }) => sum + weight * perGram + perItem * quantity, 0);
    allOrders.push(...orders);
    invoices.push({ ...header, orders: orders.map(({ _id }) => _id), totalWeight, totalCash });
    addToBalance(customer, totalWeight, totalCash);
  });
  await Order.insertMany(allOrders);
  await Invoice.insertMany(invoices);

  // ── Customer Payments (receipts) ──────────────────────────────────────────
  console.log('Seeding customer payments...');
  const receipt = (customer: Types.ObjectId, invoiceNb: string, date: Date, description: string, paid: { weight?: number; karat?: number; cash?: number }): SeedReceipt =>
    ({ customer, invoiceNb, date, description, weight: 0, karat: 995, cash: 0, currency: Currency.Usd, ...paid });

  const bulkDate = daysAgo(18);
  const receipts: SeedReceipt[] = [
    receipt(cNour._id, 'INV-001', daysAgo(28), 'Partial payment INV-001', { cash: 1133 }),
    // One receipt with several lines: the receipt page shows and prints them together.
    receipt(cPalace._id, 'INV-002', bulkDate, 'Gold payment for bulk order', { weight: 10, karat: 750 }),
    receipt(cPalace._id, 'INV-002', bulkDate, '21K scrap', { weight: 6, karat: 875 }),
    receipt(cPalace._id, 'INV-002', bulkDate, 'Cash part', { cash: 900 }),
    // Paid more than they owe: a customer with a credit.
    receipt(cHana._id, 'INV-003', daysAgo(14), 'Payment in advance', { weight: 60, karat: 995, cash: 3500 }),
    receipt(cAlNour._id, 'INV-004', daysAgo(8), 'Deposit on INV-004', { cash: 1500 }),
    receipt(cFarid._id, 'INV-005', daysAgo(4), 'Gold trade-in', { weight: 5, karat: 875 }),
  ];
  // Two of every three older invoices are partly paid, in gold or in cash.
  invoiceSpecs.forEach(({ customer, daysAgo: age }, index) => {
    if (age < 32 || index % 3 === 0) return;
    const invoiceNb = invoiceNumber(index);
    receipts.push(
      index % 2
        ? receipt(customer, invoiceNb, daysAgo(age - 2), `Gold for ${invoiceNb}`, { weight: 4 + (index % 5), karat: 750 })
        : receipt(customer, invoiceNb, daysAgo(age - 2), `Cash for ${invoiceNb}`, { cash: 150 + (index % 6) * 50 }),
    );
  });
  await Payment.insertMany(receipts);
  for (const { customer, weight, karat, cash } of receipts) addToBalance(customer, -receiptGold(weight, karat), -cash);

  // ── Supplies ──────────────────────────────────────────────────────────────
  console.log('Seeding supplies...');
  const supplyNumber = (i: number) => `SUP-${String(i + 5).padStart(3, '0')}`;
  await Supply.insertMany([
    { supplier: sMasraf._id, weight: 200, karat: Karat.K18, perGram: 48, date: daysAgo(45), description: 'Monthly 18K stock', invoiceNb: 'SUP-001', type: ItemType.Other },
    { supplier: sBeirut._id, weight: 100, karat: Karat.K21, perGram: 52, date: daysAgo(35), description: '21K refined gold', invoiceNb: 'SUP-002', type: ItemType.Other },
    { supplier: sSwiss._id, weight: 150, karat: Karat.K24, perGram: 68, date: daysAgo(25), description: 'Pure gold bars import', invoiceNb: 'SUP-003', type: ItemType.Other },
    { supplier: sMasraf._id, weight: 80, karat: Karat.K18, perGram: 49, date: daysAgo(12), description: 'Gormet chain stock', invoiceNb: 'SUP-004', type: ItemType.Gormet },
    // Enough for a second page.
    ...Array.from({ length: 20 }, (_, i) => ({
      supplier: suppliers[i % suppliers.length]._id, weight: 20 + (i % 6) * 10, karat: i % 2 ? Karat.K21 : Karat.K18, perGram: i % 2 ? 52 : 48,
      date: daysAgo(50 + i * 3), description: 'Older stock', invoiceNb: supplyNumber(i), type: itemTypes[i % itemTypes.length],
    })),
  ]);

  // ── Supply Payments ───────────────────────────────────────────────────────
  console.log('Seeding supply payments...');
  await SupplyPayment.insertMany([
    { supplier: sMasraf._id, invoiceNb: 'SUP-001', date: daysAgo(44), weight: 0, karat: 995, cash: 9600, currency: Currency.Usd, description: 'Full payment SUP-001' },
    { supplier: sBeirut._id, invoiceNb: 'SUP-002', date: daysAgo(33), weight: 0, karat: 995, cash: 5200, currency: Currency.Usd, description: 'Full payment SUP-002' },
    { supplier: sSwiss._id, invoiceNb: 'SUP-003', date: daysAgo(24), weight: 0, karat: 995, cash: 10200, currency: Currency.Usd, description: 'Partial payment SUP-003' },
    { supplier: sMasraf._id, invoiceNb: 'SUP-004', date: daysAgo(10), weight: 20, karat: 750, cash: 0, currency: Currency.Usd, description: 'Gold trade for SUP-004' },
    ...Array.from({ length: 20 }, (_, i) => ({
      supplier: suppliers[i % suppliers.length]._id, invoiceNb: supplyNumber(i), date: daysAgo(48 + i * 3),
      weight: 0, karat: 995, cash: 500 + (i % 5) * 250, currency: Currency.Usd, description: `Payment for ${supplyNumber(i)}`,
    })),
  ]);

  // ── Balances ──────────────────────────────────────────────────────────────
  console.log('Seeding balances...');
  // What the invoices added minus what the receipts paid back.
  await Balance.insertMany([...balances].map(([customer, balance]) => ({ customer: new Types.ObjectId(customer), ...balance })));

  // ── Employee Attendance ───────────────────────────────────────────────────
  console.log('Seeding employee attendance...');
  const attendanceRecords: any[] = [];
  const allEmployees = [eRami, eLara, eKarim, eMaya];
  for (let d = 6; d >= 0; d--) {
    for (const emp of allEmployees) {
      const arrival = new Date(daysAgo(d));
      arrival.setHours(8, 30, 0, 0);
      const departure = new Date(daysAgo(d));
      departure.setHours(17, 0, 0, 0);
      attendanceRecords.push({ employee: emp._id, arrival, departure });
    }
  }
  await EmployeeAttendance.insertMany(attendanceRecords);

  // ── Salary Payments ───────────────────────────────────────────────────────
  console.log('Seeding salary payments...');
  const salaryPayments: any[] = [];
  for (const emp of employees as any[]) {
    const employee = { _id: emp._id, name: emp.name, salary: emp.salary };
    // The list opens on the current month, so the dates follow today.
    for (const monthsAgo of [0, 1, 2]) {
      const date = dayOfMonth(monthsAgo, 25);
      const month = date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
      salaryPayments.push({ employee, date, amount: emp.salary, type: PaymentTypeEnum.Monthly, description: `${month} salary` });
    }
  }
  const paid = ({ _id, name, salary }: any) => ({ _id, name, salary });
  salaryPayments.push(
    { employee: paid(eRami), date: dayOfMonth(0, 10), amount: 150, type: PaymentTypeEnum.Bonus, description: 'Performance bonus' },
    { employee: paid(eLara), date: dayOfMonth(0, 5), amount: 200, type: PaymentTypeEnum.Advance, description: 'Advance on salary' },
    { employee: paid(eKarim), date: dayOfMonth(1, 15), amount: 90, type: PaymentTypeEnum.Overtime, description: 'Weekend work' },
    { employee: paid(eMaya), date: dayOfMonth(1, 28), amount: 320, type: PaymentTypeEnum.Commission, description: 'Sales commission' },
  );
  await SalaryPayment.insertMany(salaryPayments);

  // ── Expenses ──────────────────────────────────────────────────────────────
  console.log('Seeding expenses...');
  const [cMaterials, cTools, cRent, cElectricity, cTransport, cOther] = await ExpenseCategory.insertMany(
    ['Materials', 'Tools & repairs', 'Rent', 'Electricity & generator', 'Transport', 'Other'].map((name) => ({ name })),
  );
  const { OneTime, Monthly } = ExpenseType;
  const expense = (category: any, amount: number, description: string, date: Date, type = OneTime) =>
    ({ category: category._id, amount, description, date, type });
  await Expense.insertMany([
    // The list opens on the current month, so the dates follow today.
    ...[0, 1, 2, 3].flatMap((monthsAgo) => [
      expense(cRent, 500, 'Workshop rent', dayOfMonth(monthsAgo, 1), Monthly),
      expense(cElectricity, 180, 'Generator subscription', dayOfMonth(monthsAgo, 2), Monthly),
      expense(cMaterials, 75.5 + monthsAgo * 10, 'Coils', dayOfMonth(monthsAgo, 6)),
      expense(cMaterials, 40, 'Polishing compound', dayOfMonth(monthsAgo, 12)),
      expense(cTransport, 25, 'Delivery to customer', dayOfMonth(monthsAgo, 18)),
    ]),
    expense(cTools, 120, 'Laser machine repair', dayOfMonth(0, 9)),
    expense(cOther, 15, 'Gift for a customer', dayOfMonth(0, 20)),
  ]);

  // ── Daily Workflows ───────────────────────────────────────────────────────
  console.log('Seeding daily workflows...');
  const workflows: any[] = [];
  for (let d = 4; d >= 0; d--) {
    workflows.push({
      date: daysAgo(d),
      reports: [
        { from: Sector.Inventory, to: Sector.Melting, karat: Karat.K18, weight: 50 + d * 5, quantity: 0, description: 'Melting batch' },
        { from: Sector.Melting, to: Sector.Table, karat: Karat.K18, weight: 48 + d * 5, quantity: 0, description: 'Rolled to table' },
        { from: Sector.Table, to: Sector.Saw, karat: Karat.K18, weight: 45 + d * 4, quantity: 10 + d, description: 'Cut pieces' },
        { from: Sector.Saw, to: Sector.Setting, karat: Karat.K18, weight: 44 + d * 4, quantity: 10 + d, description: 'Sent to setting' },
        { from: Sector.Setting, to: Sector.Delivery, karat: Karat.K18, weight: 43 + d * 3, quantity: 8 + d, description: 'Ready for delivery' },
      ],
      balances: [
        { sector: Sector.Inventory, weight: 1200 - d * 10, quantity: 0, karat: Karat.K18 },
        { sector: Sector.Melting, weight: 2 + d, quantity: 0, karat: Karat.K18 },
        { sector: Sector.Table, weight: 3 + d, quantity: 0, karat: Karat.K18 },
        { sector: Sector.Setting, weight: 1 + d, quantity: 2, karat: Karat.K18 },
        { sector: Sector.Delivery, weight: 43 + d * 3, quantity: 8 + d, karat: Karat.K18 },
      ],
    });
  }
  await DailyWorkflow.insertMany(workflows);

  await seedFactory({ rami: eRami.id, lara: eLara.id, karim: eKarim.id });

  // ── Done ──────────────────────────────────────────────────────────────────
  console.log('\n✔  Database seeded successfully!\n');
  console.log('Demo credentials:');
  console.log('  Admin   → admin@goldlab.com   / Admin@123');
  console.log('  Manager → sara@goldlab.com    / Manager@123');
  console.log('  User    → ali@goldlab.com     / User@123');
  console.log('  Moderator (read-only) → dana@goldlab.com / Moderator@123');
  console.log('  Not approved yet      → omar@goldlab.com / User@123\n');

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

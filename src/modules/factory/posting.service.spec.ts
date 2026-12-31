import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import { averageFineness, toFineness, toKarat, toMg } from 'src/utils/factory-gold';
import { Karat } from '../order/schema/order.schema';
import { MovementKind } from './factory.constants';
import { FactoryModule } from './factory.module';
import { Posting, PostingService } from './posting.service';
import { GoldHolder } from './schema/gold-movement.schema';
import { FactorySetupService } from './setup.service';

jest.setTimeout(60_000);

/** Runs on a real database, because it checks transactions. */
describe('PostingService', () => {
  let mongo: MongoMemoryReplSet;
  let module: TestingModule;
  let db: Connection;
  let posting: PostingService;

  const ali = new Types.ObjectId();
  const sara = new Types.ObjectId();
  const at = (section: string, employee: Types.ObjectId | null = null): GoldHolder => ({ section, employee });

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    module = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongo.getUri('test')), FactoryModule],
    }).compile();
    db = module.get(getConnectionToken());
    await Promise.all(Object.values(db.models).map((model) => model.init()));
    posting = module.get(PostingService);
  });

  afterAll(async () => {
    await module?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await Promise.all(Object.values(db.models).map((model) => model.deleteMany({})));
    await module.get(FactorySetupService).addMissing();
  });

  let request = 0;
  const entry = (from: GoldHolder | null, to: GoldHolder | null, grams: number, more: Partial<Posting> = {}): Posting => ({
    requestId: `test-${++request}`, kind: MovementKind.Transfer, from, to, line: 'wedding', karatGroup: Karat.K18,
    weightMg: toMg(grams), form: more.count ? 'rings' : 'metal', date: new Date(), createdBy: null, ...more,
  });
  const receive = (grams: number, karat = 750, more: Partial<Posting> = {}) =>
    posting.post([entry(at('receiving'), at('vault'), grams, { fineness: toFineness(karat), ...more })]);
  const move = async (...args: Parameters<typeof entry>) => (await posting.post([entry(...args)]))[0];
  const undo = (id: Types.ObjectId) => posting.reverse(id.toString(), { requestId: `undo-${++request}`, createdBy: null });
  const balance = async ({ section, employee }: GoldHolder) => {
    const row = await db.model('GoldBalance').findOne({ section, employee, karatGroup: Karat.K18 }).lean<any>();
    return row ? { weight: row.weightMg / 1000, pure: row.pureMg, count: row.count } : null;
  };
  const allBalances = () =>
    db.model('GoldBalance').find().sort({ section: 1, employee: 1, karatGroup: 1 }).select('-_id section employee karatGroup weightMg pureMg count').lean();

  it('moves gold from the giver to the receiver', async () => {
    await receive(100);
    await move(at('vault'), at('rolling', ali), 60);
    expect(await balance(at('vault'))).toMatchObject({ weight: 40 });
    expect(await balance(at('rolling', ali))).toMatchObject({ weight: 60, pure: 45226 });
    // Outside the factory has no balance.
    expect(await balance(at('receiving'))).toBeNull();
  });

  it('refuses to hand out more than the giver holds, and saves nothing', async () => {
    await receive(100);
    await expect(move(at('vault'), at('rolling', ali), 100.001)).rejects.toMatchObject({
      code: 'FACTORY_INSUFFICIENT_GOLD',
      response: { params: { section: 'vault', held: 100 } },
    });
    expect(await balance(at('rolling', ali))).toBeNull();
    expect(await db.model('GoldMovement').countDocuments()).toBe(1);
  });

  it('saves several entries together or not at all', async () => {
    await receive(100);
    await expect(
      posting.post([entry(at('vault'), at('rolling', ali), 60), entry(at('vault'), at('rolling', sara), 60)]),
    ).rejects.toMatchObject({ code: 'FACTORY_INSUFFICIENT_GOLD' });
    expect(await balance(at('vault'))).toMatchObject({ weight: 100 });
  });

  it('does not overspend when two entries are saved at the same time', async () => {
    await receive(100);
    const results = await Promise.allSettled([ali, sara].map((worker) => move(at('vault'), at('rolling', worker), 70)));
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await balance(at('vault'))).toMatchObject({ weight: 30 });
  });

  it('saves a repeated request once, even at the same time, and numbers entries without gaps', async () => {
    await receive(100);
    const twice = entry(at('vault'), at('rolling', ali), 10);
    const [first, second] = await Promise.all([posting.post([twice]), posting.post([twice])]);
    const [third] = await posting.post([twice]);
    expect(new Set([first[0], second[0], third].map(({ _id }) => String(_id))).size).toBe(1);
    expect(await balance(at('vault'))).toMatchObject({ weight: 90 });
    expect((await move(at('vault'), at('rolling', ali), 1)).no).toBe(3);
  });

  it('keeps the weight, pure gold and average of mixed karats, and leaves nothing at zero', async () => {
    await receive(100, 746);
    await receive(200, 750);
    const { pure } = (await balance(at('vault')))!;
    expect(toKarat(averageFineness(toMg(300), pure))).toBeCloseTo(748.667, 1);

    for (const grams of [33.333, 33.333, 233.334]) await move(at('vault'), at('rolling', ali), grams);
    expect(await balance(at('vault'))).toEqual({ weight: 0, pure: 0, count: 0 });
    expect((await balance(at('rolling', ali)))!.pure).toBe(pure);
  });

  describe('count', () => {
    beforeEach(async () => {
      await receive(500);
      await move(at('vault'), at('bench', ali), 400);
    });

    it('starts at the bench and follows the rings', async () => {
      await move(at('bench', ali), at('engraving', sara), 200, { count: 40 });
      expect(await balance(at('engraving', sara))).toMatchObject({ weight: 200, count: 40 });
      await expect(move(at('engraving', sara), at('vault'), 100, { count: 41 })).rejects.toMatchObject({
        code: 'FACTORY_INSUFFICIENT_COUNT',
      });
    });

    it('uses up rings that came back for rework before making new ones', async () => {
      await move(at('bench', ali), at('engraving', sara), 200, { count: 40 });
      await move(at('engraving', sara), at('bench', ali), 50, { count: 10 });
      expect(await balance(at('bench', ali))).toMatchObject({ count: 10 });

      const out = await move(at('bench', ali), at('engraving', sara), 240, { count: 60 });
      expect(out).toMatchObject({ countOut: 10, countIn: 60 });
      expect(await balance(at('bench', ali))).toMatchObject({ count: 0 });
      expect(await balance(at('engraving', sara))).toMatchObject({ count: 90 });

      await undo(out._id);
      expect(await balance(at('bench', ali))).toMatchObject({ count: 10 });
      expect(await balance(at('engraving', sara))).toMatchObject({ count: 30 });
    });

    it('ends when rings are melted', async () => {
      await move(at('bench', ali), at('melting'), 50, { count: 10 });
      expect(await balance(at('melting'))).toMatchObject({ weight: 50, count: 0 });
    });
  });

  describe('reversal', () => {
    it('restores both balances exactly, even after the average karat changed', async () => {
      const [first] = await receive(100, 740);
      const before = await allBalances();
      const [second] = await receive(77.777, 755.5);
      await undo(second._id);
      expect(await allBalances()).toEqual(before);

      const out = await move(at('vault'), at('rolling', ali), 40);
      await receive(50, 760);
      const reversal = await undo(out._id);
      expect(reversal).toMatchObject({ kind: 'reversal', from: at('rolling', ali), to: at('vault') });
      expect(await balance(at('rolling', ali))).toEqual({ weight: 0, pure: 0, count: 0 });
      expect((await balance(at('vault')))!.pure).toBe(first.pureMg + Math.round((50_000 * 760) / 995));
    });

    it('is refused when the receiver has passed the gold on', async () => {
      await receive(100);
      const out = await move(at('vault'), at('rolling', ali), 60);
      await move(at('rolling', ali), at('bench', sara), 30);
      await expect(undo(out._id)).rejects.toMatchObject({ code: 'FACTORY_INSUFFICIENT_GOLD' });
    });

    it('happens once, and cannot itself be reversed', async () => {
      await receive(100);
      const out = await move(at('vault'), at('rolling', ali), 60);
      const results = await Promise.allSettled([undo(out._id), undo(out._id)]);
      expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      const reversal = await db.model('GoldMovement').findOne({ reversalOf: out._id });
      await expect(undo(reversal!._id as Types.ObjectId)).rejects.toMatchObject({ code: 'FACTORY_CANNOT_REVERSE' });
      expect(await balance(at('vault'))).toMatchObject({ weight: 100 });
    });
  });

  it('is part of a larger transaction when given its session', async () => {
    const session = await db.startSession();
    await expect(
      session.withTransaction(async () => {
        await posting.post([entry(at('receiving'), at('vault'), 100, { fineness: 750_000 })], session);
        throw new Error('the invoice failed');
      }),
    ).rejects.toThrow('the invoice failed');
    await session.endSession();
    expect(await balance(at('vault'))).toBeNull();
  });

  it('adds the default setup once and keeps changes', async () => {
    const sections = db.model('FactorySection');
    const total = await sections.countDocuments();
    await sections.updateOne({ code: 'bench' }, { routesTo: ['vault'], active: false });
    await Promise.all([1, 2].map(() => module.get(FactorySetupService).addMissing()));
    expect(await sections.countDocuments()).toBe(total);
    expect(await sections.findOne({ code: 'bench' })).toMatchObject({ routesTo: ['vault'], active: false });
    expect(await db.model('FactorySetting').countDocuments()).toBe(1);
  });
});

import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import * as request from 'supertest';
import { AllExceptionsFilter } from 'src/common/filters/all-exceptions.filter';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { FactoryModule } from './factory.module';
import { FactorySetupService } from './setup.service';

jest.setTimeout(90_000);

const quiet = { child: () => ({ warn: () => {}, error: () => {} }) } as any;

/** Losses: melting, closing counts, broken pieces, recovery and the report, on a real database. */
describe('Factory losses', () => {
  let mongo: MongoMemoryReplSet;
  let app: INestApplication;
  let db: Connection;
  let role: string;
  let workers: Record<'rami' | 'lara' | 'karim', string>;

  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const module = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongo.getUri('test')), FactoryModule],
      providers: [{ provide: APP_GUARD, useClass: RolesGuard }],
    }).compile();
    app = module.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { _id: new Types.ObjectId(), role };
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter(quiet));
    db = module.get(getConnectionToken());
    await Promise.all(Object.values(db.models).map((model) => model.init()));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    role = 'manager';
    await Promise.all(Object.values(db.models).map((model) => model.deleteMany({})));
    await app.get(FactorySetupService).addMissing();
    const add = async (name: string, sections: string[]) =>
      (await post('/employees/add', { name, salary: 1, sections, phone: '' }).expect(201)).body._id;
    workers = {
      rami: await add('Rami', ['rolling', 'bench']),
      lara: await add('Lara', ['engraving', 'polishing']),
      karim: await add('Karim', ['setting']),
    };
  });

  const post = (url: string, body: object) => request(app.getHttpServer()).post(url).send(body);
  const get = (url: string) => request(app.getHttpServer()).get(url);
  const place = (text: string) => {
    const [section, name] = text.split('/');
    return { section, ...(name && { employee: workers[name as keyof typeof workers] }) };
  };
  const body = (from: string, to: string, weight: number, more: object = {}) => ({
    requestId: randomUUID(), from: place(from), to: place(to), line: 'wedding', karatGroup: '18K', weight, form: 'metal', ...more,
  });
  const move = async (...args: Parameters<typeof body>) => (await post('/factory/movements/add', body(...args)).expect(201)).body;
  const rings = (count: number) => ({ form: 'rings', count });
  const holds = async (query = '') =>
    Object.fromEntries(
      (await get(`/factory/balances${query}`).expect(200)).body.map((row: any) => [
        [row.section, row.employee?.name].filter(Boolean).join('/'),
        [row.weight, row.count],
      ]),
    );
  const integrity = async () => {
    role = 'admin';
    return (await get('/factory/integrity').expect(200)).body;
  };

  const send = async (url: string, data: object, status = 201) => {
    const response = await post(`/factory/${url}`, { requestId: randomUUID(), ...data });
    if (response.status !== status) throw new Error(`${url}: ${response.status} ${JSON.stringify(response.body)}`);
    return response.body;
  };
  const fails = async (code: string, url: string, data: object) => {
    const response = await post(`/factory/${url}`, { requestId: randomUUID(), ...data });
    expect({ status: response.status, code: response.body.code }).toEqual({ status: 422, code });
  };
  const amount = (weight: number, count = 0) => ({ weight, count });
  const closing = (holder: string, expected: object, weighed: object, more: object = {}) => ({
    holder: place(holder), lines: [{ karatGroup: '18K', expected, weighed }], ...more,
  });
  const metal = (weight: number, karatGroup = '24K', from = 'vault') => ({ from: place(from), karatGroup, weight, form: 'metal' });
  const melt = (inputs: object[], alloy: number, output: object, more: object = {}) => ({
    line: 'wedding', inputs, alloy, output: { to: place('vault'), karatGroup: '18K', karat: 750, color: 'yellow', ...output }, ...more,
  });

  /** The example in the plan: 100 rings, solder and stones in, 1 g missing at the end. */
  const settingDay = async () => {
    await move('receiving', 'vault', 515);
    await move('vault', 'rolling/rami', 500);
    await move('rolling/rami', 'bench/rami', 500);
    await move('bench/rami', 'engraving/lara', 500, rings(100));
    await move('engraving/lara', 'setting/karim', 500, rings(100));
    await move('vault', 'setting/karim', 10, { form: 'solder' });
    await move('vault', 'setting/karim', 5, { form: 'stones' });
    await move('setting/karim', 'polishing/lara', 506, rings(100));
    await move('setting/karim', 'vault', 3, { form: 'solder' });
    return move('setting/karim', 'vault', 5, { form: 'filings' });
  };

  describe('melting', () => {
    it('makes 750 from 100 g of 995 and 32.67 g of alloy', async () => {
      await move('receiving', 'vault', 100, { karatGroup: '24K', karat: 995 });
      const saved = await send('melts/add', melt([metal(100)], 32.67, { weight: 132.5 }));
      expect(saved).toMatchObject({
        no: 1, weightIn: 100, alloy: 32.67, expectedKarat: 749.981, loss: 0.17, output: { weight: 132.5, karat: 750 }, reversedAt: null,
      });
      // 100 − 132.5 × 750 ÷ 995
      expect(saved.lossPure).toBeCloseTo(0.126, 3);
      expect(await holds()).toEqual({ vault: [132.5, 0] });
      expect((await get('/factory/balances')).body[0]).toMatchObject({ karatGroup: '18K' });
      expect(await integrity()).toEqual({ ok: true, differences: [] });
    });

    it('melts several inputs, saves once, and reverses as a whole', async () => {
      await move('receiving', 'vault', 100, { karatGroup: '24K', karat: 995 });
      await move('receiving', 'vault', 50);
      await move('vault', 'melting', 20);
      const data = { requestId: randomUUID(), ...melt([metal(60), metal(30, '18K'), metal(20, '18K', 'melting')], 19.6, { weight: 129 }) };
      const first = await send('melts/add', data);
      expect(await send('melts/add', data)).toEqual(first);
      const after = (await get('/factory/balances')).body.map((row: any) => [row.section, row.karatGroup, row.weight]);
      expect(after).toEqual(expect.arrayContaining([['vault', '24K', 40], ['vault', '18K', 129]]));

      const movements = (await get('/factory/movements?kind=melt')).body.data;
      expect(movements).toHaveLength(4);
      await fails('FACTORY_PART_OF_MELT', `movements/${movements[0]._id}/reverse`, {});

      const again = { requestId: randomUUID() };
      expect(await send(`melts/${first._id}/reverse`, again)).toMatchObject({ reversedAt: expect.any(String) });
      await send(`melts/${first._id}/reverse`, again);
      await fails('FACTORY_ALREADY_REVERSED', `melts/${first._id}/reverse`, {});
      const back = (await get('/factory/balances')).body.map((row: any) => [row.section, row.karatGroup, row.weight]);
      expect(back).toEqual(expect.arrayContaining([['vault', '24K', 100], ['vault', '18K', 30], ['melting', '18K', 20]]));
      expect(await integrity()).toEqual({ ok: true, differences: [] });
    });

    it('refuses what cannot be right, and saves nothing', async () => {
      await move('receiving', 'vault', 100, { karatGroup: '24K', karat: 995 });
      await fails('FACTORY_INSUFFICIENT_GOLD', 'melts/add', melt([metal(60), metal(60)], 0, { weight: 100 }));
      await fails('FACTORY_REASON_REQUIRED', 'melts/add', melt([metal(100)], 10, { weight: 111, karat: 740 }));
      await fails('FACTORY_REASON_REQUIRED', 'melts/add', melt([metal(100)], 40, { weight: 139 }));
      await fails('FACTORY_ROUTE_NOT_ALLOWED', 'melts/add', melt([metal(1, '24K', 'finished')], 0, { weight: 1 }));
      expect(await holds()).toEqual({ vault: [100, 0] });
      expect((await get('/factory/melts')).body).toMatchObject({ total: 0 });
      // The refused ones didn't use up a number.
      expect(await send('melts/add', melt([metal(100)], 40, { weight: 139 }, { note: 'Tested again' }))).toMatchObject({ no: 1 });
    });
  });

  describe('closing count', () => {
    it('finds exactly 1 g for the setting example', async () => {
      await settingDay();
      const saved = await send('closings/add', closing('setting/karim', amount(1), amount(0)));
      expect(saved).toMatchObject({ no: 1, section: 'setting', employee: { name: 'Karim' }, lines: [{ loss: 1, lossPure: 0.754 }] });
      expect(await holds()).not.toHaveProperty('setting/Karim');
      expect((await get('/factory/closings/latest')).body).toMatchObject([{ section: 'setting', employee: workers.karim }]);
      expect(await integrity()).toEqual({ ok: true, differences: [] });
    });

    it('sets a new starting point that earlier entries cannot change', async () => {
      const last = await settingDay();
      const saved = await send('closings/add', closing('setting/karim', amount(1), amount(0)));
      const yesterday = new Date(Date.now() - 86_400_000).toISOString();
      await fails('FACTORY_BEFORE_CLOSING', 'movements/add', body('vault', 'setting/karim', 1, { date: yesterday }));
      await fails('FACTORY_CLOSED', `movements/${last._id}/reverse`, {});
      await move('vault', 'setting/karim', 2);

      const loss = (await get('/factory/movements?kind=loss')).body.data[0];
      await fails('FACTORY_PART_OF_CLOSING', `movements/${loss._id}/reverse`, {});
      await send(`closings/${saved._id}/reverse`, {});
      expect((await holds())['setting/Karim']).toEqual([3, 0]);
      // Open again.
      await send(`movements/${last._id}/reverse`, {});
      expect((await holds())['setting/Karim']).toEqual([8, 0]);
      expect(await integrity()).toEqual({ ok: true, differences: [] });
    });

    it('is refused if the balance changed while weighing, or a karat was left out', async () => {
      await settingDay();
      await move('vault', 'setting/karim', 2);
      await fails('FACTORY_CLOSING_STALE', 'closings/add', closing('setting/karim', amount(1), amount(0)));
      await move('receiving', 'vault', 5, { karatGroup: '21K' });
      await move('vault', 'setting/karim', 5, { karatGroup: '21K' });
      await fails('FACTORY_CLOSING_STALE', 'closings/add', closing('setting/karim', amount(3), amount(3)));
      await fails('FACTORY_NOTHING_TO_CLOSE', 'closings/add', closing('customer', amount(0), amount(0)));
    });

    it('asks for a reason for a gain or missing pieces, and only undoes the last count', async () => {
      await settingDay();
      const polishing = (weight: number, count: number, more?: object) =>
        closing('polishing/lara', amount(506, 100), amount(weight, count), more);
      await fails('FACTORY_REASON_REQUIRED', 'closings/add', polishing(505, 99));
      await fails('FACTORY_REASON_REQUIRED', 'closings/add', polishing(507, 100));
      const first = await send('closings/add', polishing(507, 99, { reason: 'Lost one, dust from another batch' }));
      expect(first.lines[0]).toMatchObject({ loss: -1, weighed: { weight: 507, count: 99 } });
      const second = await send('closings/add', closing('polishing/lara', amount(507, 99), amount(507, 99)));
      await fails('FACTORY_NOT_LATEST_CLOSING', `closings/${first._id}/reverse`, {});
      await send(`closings/${second._id}/reverse`, {});
      await send(`closings/${first._id}/reverse`, {});
      expect((await holds())['polishing/Lara']).toEqual([506, 100]);
      expect(await integrity()).toEqual({ ok: true, differences: [] });
    });

    it('lets only one of two counts at the same time through', async () => {
      await settingDay();
      const count = () => post('/factory/closings/add', { requestId: randomUUID(), ...closing('setting/karim', amount(1), amount(0.5)) });
      const statuses = (await Promise.all([count(), count()])).map(({ status }) => status).sort();
      expect(statuses).toEqual([201, 422]);
      expect((await holds())['setting/Karim']).toEqual([0.5, 0]);
    });
  });

  it('takes broken pieces out of the count and keeps their weight', async () => {
    await settingDay();
    const broken = (count: number, more: object = {}) => ({
      holder: place('polishing/lara'), line: 'wedding', karatGroup: '18K', form: 'rings', count, reason: 'Cracked', ...more,
    });
    await fails('FACTORY_INSUFFICIENT_COUNT', 'movements/broken', broken(101));
    await post('/factory/movements/broken', { requestId: randomUUID(), ...broken(2, { reason: '' }) }).expect(400);
    await send('movements/broken', broken(2));
    expect((await holds())['polishing/Lara']).toEqual([506, 98]);
    const [saved] = (await get('/factory/movements')).body.data;
    expect(saved).toMatchObject({ kind: 'count-adjust', weight: 0, count: 2, note: 'Cracked' });
    await send(`movements/${saved._id}/reverse`, {});
    expect((await holds())['polishing/Lara']).toEqual([506, 100]);
    expect(await integrity()).toEqual({ ok: true, differences: [] });
  });

  describe('report', () => {
    const report = async (query = '') => (await get(`/factory/reports/losses${query}`).expect(200)).body;

    it('shows the loss of each worker, what was recovered, and what is over the limit', async () => {
      await settingDay();
      await send('closings/add', closing('setting/karim', amount(1), amount(0)));
      await send('movements/broken', {
        holder: place('polishing/lara'), line: 'wedding', karatGroup: '18K', form: 'rings', count: 2, reason: 'Cracked',
      });
      await move('receiving', 'vault', 100, { karatGroup: '24K', karat: 995 });
      await send('melts/add', melt([metal(100)], 32.67, { weight: 132.5 }, { employee: undefined }));
      const recovered = await send('recoveries/add', { section: 'setting', line: 'wedding', weight: 0.4, karat: 995 });
      expect(recovered).toMatchObject({ kind: 'recovery', recoveredFrom: 'setting', karatGroup: '24K' });

      const all = await report();
      const setting = all.sections.find(({ section }: any) => section === 'setting');
      // 1 g lost out of the 515 g received.
      expect(setting).toMatchObject({
        received: { weight: 515 }, loss: { weight: 1, pure: 0.754 }, recovered: { pure: 0.4 }, net: 0.354, lossPct: 0.194,
        allowedLossPct: null, overLimit: false,
      });
      expect(all.sections.find(({ section }: any) => section === 'melting')).toMatchObject({ received: { weight: 100 }, loss: { weight: 0.17 } });
      expect(all.sections.find(({ section }: any) => section === 'polishing')).toMatchObject({ count: 2, loss: { weight: 0 } });
      expect(all.sections.map(({ section }: any) => section)).not.toContain('vault');
      expect(all.holders.find(({ employee }: any) => employee?.name === 'Karim')).toMatchObject({ line: 'wedding', loss: { weight: 1 } });
      expect(all.total.loss.weight).toBeCloseTo(1.17, 3);
      expect(all.lines).toMatchObject([{ line: 'wedding' }]);
      expect(await report('?line=laser')).toMatchObject({ sections: [], total: { net: 0 } });
      expect(await integrity()).toEqual({ ok: true, differences: [] });

      await request(app.getHttpServer()).patch('/factory/sections/setting').send({ allowedLossPct: 0.1 }).expect(200);
      expect((await report()).sections.find(({ section }: any) => section === 'setting').overLimit).toBe(true);
    });

    it('leaves out what was reversed', async () => {
      await settingDay();
      const saved = await send('closings/add', closing('setting/karim', amount(1), amount(0)));
      await send(`closings/${saved._id}/reverse`, {});
      const dust = await send('recoveries/add', { section: 'setting', line: 'wedding', weight: 0.4, karat: 995 });
      await send(`movements/${dust._id}/reverse`, {});
      expect((await report()).total).toMatchObject({ loss: { weight: 0 }, recovered: { weight: 0 }, net: 0, count: 0 });
    });
  });

  describe('settings', () => {
    const patch = (url: string, data: object) => request(app.getHttpServer()).patch(`/factory/${url}`).send(data);

    it('are changed by an admin only', async () => {
      await patch('settings', { colors: ['yellow'] }).expect(403);
      await patch('sections/setting', { allowedLossPct: 1 }).expect(403);
      await post('/factory/sections/add', {}).expect(403);
    });

    it('keep the karat ranges apart and the built-in descriptions', async () => {
      role = 'admin';
      const { karatRanges, forms, colors } = (await get('/factory/settings')).body;
      const [first, ...rest] = karatRanges;
      expect((await patch('settings', { karatRanges: [{ ...first, max: 870 }, ...rest] }).expect(422)).body.code).toBe('FACTORY_KARAT_RANGE_INVALID');
      await patch('settings', { karatRanges: rest }).expect(400);
      expect((await patch('settings', { forms: ['metal'] }).expect(422)).body.code).toBe('FACTORY_VALUE_FIXED');
      await patch('settings', { colors: ['أصفر'] }).expect(400);
      const saved = await patch('settings', { colors: [...colors, 'rose-gold'], forms: [...forms, 'wire'] }).expect(200);
      expect(saved.body).toMatchObject({ colors: expect.arrayContaining(['rose-gold']), karatRanges });
      await move('receiving', 'vault', 1, { color: 'rose-gold', form: 'wire' });
    });

    it('add a section that works at once', async () => {
      role = 'admin';
      const enamel = { code: 'enamel', lines: ['wedding'], countMode: 'balanced', needsWorker: false, routesTo: ['vault'] };
      await post('/factory/sections/add', enamel).expect(201);
      expect((await post('/factory/sections/add', enamel).expect(422)).body.code).toBe('FACTORY_SECTION_EXISTS');
      await move('receiving', 'vault', 5);
      await move('vault', 'enamel', 5);
      expect((await patch('sections/enamel', { active: false }).expect(422)).body.code).toBe('FACTORY_SECTION_IN_USE');
      await move('enamel', 'vault', 5);
      await patch('sections/enamel', { active: false }).expect(200);
      const codes = async (query = '') => (await get(`/factory/sections${query}`)).body.map(({ code }: any) => code);
      expect(await codes()).not.toContain('enamel');
      expect(await codes('?all=true')).toContain('enamel');
      await fails('FACTORY_ROUTE_NOT_ALLOWED', 'movements/add', body('vault', 'enamel', 1));
    });

    it('protect the sections the system needs', async () => {
      role = 'admin';
      for (const [code, change] of [['vault', { active: false }], ['melting', { active: false }], ['customer', { countMode: 'none' }]] as const) {
        expect((await patch(`sections/${code}`, change).expect(422)).body.code).toBe('FACTORY_SECTION_FIXED');
      }
      expect((await patch('sections/setting', { routesTo: ['loss'] }).expect(422)).body.code).toBe('FACTORY_ROUTE_NOT_ALLOWED');
      await patch('sections/setting', { allowedLossPct: null, routesTo: ['vault'] }).expect(200);
    });
  });

  it('lets a moderator look but not save', async () => {
    role = 'moderator';
    await get('/factory/melts').expect(200);
    await get('/factory/closings').expect(200);
    await post('/factory/melts/add', {}).expect(403);
    await post('/factory/closings/add', {}).expect(403);
    await post('/factory/movements/broken', {}).expect(403);
  });
});

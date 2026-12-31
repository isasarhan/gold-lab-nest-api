import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { promisify } from 'util';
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

const run = promisify(execFile);
const quiet = { child: () => ({ warn: () => {}, error: () => {} }) } as any;

/** The routes as the web app uses them, on a real database. */
describe('Factory routes', () => {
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
  const refused = async (code: string, ...args: Parameters<typeof body>) => {
    const response = await post('/factory/movements/add', body(...args));
    expect({ status: response.status, code: response.body.code }).toEqual({ status: 422, code });
    return response.body;
  };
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

  const weddingDay = async () => {
    await move('receiving', 'vault', 600);
    await move('vault', 'rolling/rami', 520);
    await move('rolling/rami', 'bench/rami', 519);
    await move('bench/rami', 'engraving/lara', 505, rings(100));
    await move('bench/rami', 'vault', 13, { form: 'filings' });
    await move('engraving/lara', 'setting/karim', 500, rings(100));
    await move('vault', 'setting/karim', 10, { form: 'solder' });
    await move('receiving', 'vault', 5, { form: 'stones' });
    await move('vault', 'setting/karim', 5, { form: 'stones' });
    await move('setting/karim', 'polishing/lara', 506, rings(100));
    await move('setting/karim', 'vault', 3, { form: 'solder' });
    await move('setting/karim', 'vault', 5, { form: 'filings' });
    await move('polishing/lara', 'finished', 505.5, rings(100));
    return move('finished', 'customer', 101.1, rings(20));
  };

  it('follows a wedding-ring day, leaving the loss with each worker', async () => {
    await weddingDay();
    expect(await holds()).toEqual({
      vault: [91, 0],
      'rolling/Rami': [1, 0],
      'bench/Rami': [1, 0],
      'engraving/Lara': [5, 0],
      // The example in the plan: 515 g in, 514 g out.
      'setting/Karim': [1, 0],
      'polishing/Lara': [0.5, 0],
      finished: [404.4, 80],
    });
    expect(await holds('?line=wedding')).toEqual(await holds());
    expect(await holds('?line=laser')).toEqual({});
    expect(await integrity()).toEqual({ ok: true, differences: [] });

    const contents = (await get('/factory/contents?section=vault').expect(200)).body;
    expect(contents.map(({ form, weight }: any) => [form, weight])).toEqual([['metal', 80], ['filings', 18], ['solder', -7]]);
  });

  it('shows entries in grams with names, newest first, and filters them', async () => {
    const last = await weddingDay();
    expect(last).toMatchObject({ no: 14, weight: 101.1, karat: 750, count: 20, from: { section: 'finished', employee: null } });
    const list = async (query: string) => (await get(`/factory/movements?${query}`).expect(200)).body;
    expect((await list('pageSize=5')).data.map(({ no }: any) => no)).toEqual([14, 13, 12, 11, 10]);
    expect(await list(`employee=${workers.karim}`)).toMatchObject({ total: 6 });
    // Lara also polishes: only her engraving.
    expect(await list(`employee=${workers.lara}&section=engraving`)).toMatchObject({ total: 2 });
    expect((await list('searchTerm=13')).data[0]).toMatchObject({ no: 13, from: { section: 'polishing', employee: { name: 'Lara' } } });
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    expect(await list(`startDate=${tomorrow}`)).toMatchObject({ total: 0 });
  });

  it('refuses handovers that make no sense in the factory', async () => {
    await move('receiving', 'vault', 100);
    await refused('FACTORY_ROUTE_NOT_ALLOWED', 'vault', 'customer', 1);
    await refused('FACTORY_UNKNOWN_SECTION', 'vault', 'kitchen', 1);
    await refused('FACTORY_WORKER_REQUIRED', 'vault', 'rolling', 1);
    await refused('FACTORY_WORKER_NOT_IN_SECTION', 'vault', 'rolling/karim', 1);
    await refused('FACTORY_WORKER_NOT_ALLOWED', 'receiving', 'vault/rami', 1);
    await refused('FACTORY_COUNT_REQUIRED', 'vault', 'engraving/lara', 1, { form: 'rings' });
    await refused('FACTORY_COUNT_NOT_ALLOWED', 'vault', 'rolling/rami', 1, { count: 5 });
    await refused('FACTORY_LINE_NOT_ALLOWED', 'vault', 'rolling/rami', 1, { line: 'gourmet' });
    await refused('FACTORY_LINE_NOT_READY', 'vault', 'rolling/rami', 1, { line: 'laser' });
    await refused('FACTORY_UNKNOWN_VALUE', 'vault', 'rolling/rami', 1, { color: 'blue' });
    await refused('FACTORY_KARAT_NOT_ALLOWED', 'vault', 'rolling/rami', 1, { karat: 750 });
    await refused('FACTORY_FUTURE_DATE', 'vault', 'rolling/rami', 1, { date: new Date(Date.now() + 86_400_000) });
    expect((await refused('FACTORY_INSUFFICIENT_GOLD', 'vault', 'rolling/rami', 101)).params).toEqual({
      section: 'vault', karat: '18K', held: 100,
    });
    await post('/factory/movements/add', body('vault', 'rolling/rami', 0)).expect(400);
    await post('/factory/movements/add', body('vault', 'rolling/rami', 1.0001)).expect(400);
    await post('/factory/movements/add', { ...body('vault', 'rolling/rami', 1), extra: 1 }).expect(400);
    expect(await holds()).toEqual({ vault: [100, 0] });
  });

  it('groups the karat of gold from outside', async () => {
    expect(await move('receiving', 'vault', 1, { karat: 746.5, karatGroup: undefined })).toMatchObject({ karatGroup: '18K', karat: 746.5 });
    expect(await move('receiving', 'vault', 1, { karatGroup: '24K' })).toMatchObject({ karat: 995, pure: 1 });
    expect(await move('receiving', 'vault', 1, { karat: 910, karatGroup: '21K' })).toMatchObject({ karatGroup: '21K', karat: 910 });
    await refused('FACTORY_KARAT_GROUP_REQUIRED', 'receiving', 'vault', 1, { karat: 910, karatGroup: undefined });
    await refused('FACTORY_KARAT_GROUP_MISMATCH', 'receiving', 'vault', 1, { karat: 875, karatGroup: '18K' });
  });

  it('lets a worker who left hand back their gold, but not take more', async () => {
    await move('receiving', 'vault', 100);
    await move('vault', 'rolling/rami', 50);
    await request(app.getHttpServer()).put(`/employees/${workers.rami}`).send({ active: false }).expect(200);
    await refused('FACTORY_WORKER_NOT_IN_SECTION', 'vault', 'rolling/rami', 1);
    await move('rolling/rami', 'vault', 50);
    expect(await holds()).toEqual({ vault: [100, 0] });
  });

  it('keeps employees with gold history, and filters them by section', async () => {
    await move('receiving', 'vault', 100);
    await move('vault', 'rolling/rami', 50);
    const kept = await request(app.getHttpServer()).delete(`/employees/${workers.rami}`).expect(409);
    expect(kept.body.code).toBe('EMPLOYEE_HAS_GOLD_HISTORY');
    await request(app.getHttpServer()).delete(`/employees/${workers.karim}`).expect(200);
    // As they were saved before the field existed.
    await db.model('Employee').updateOne({ _id: workers.lara }, { $unset: { active: 1 } });
    expect((await get('/employees?section=polishing&active=true')).body.data.map(({ name }: any) => name)).toEqual(['Lara']);
    expect((await get('/employees?section=setting')).body.data).toEqual([]);
  });

  it('saves the opening balance once, by an admin, before go-live', async () => {
    const opening = {
      requestId: randomUUID(),
      items: [
        { to: place('vault'), line: 'wedding', karat: 746, weight: 1000, form: 'metal' },
        { to: place('engraving/lara'), line: 'wedding', karatGroup: '18K', weight: 50, ...rings(10) },
        { to: place('finished'), line: 'gourmet', karat: 752.5, weight: 20, form: 'other' },
      ],
    };
    await post('/factory/opening', opening).expect(403);
    role = 'admin';
    await post('/factory/opening', opening).expect(201);
    await post('/factory/opening', opening).expect(201);
    expect(await holds()).toEqual({ vault: [1000, 0], 'engraving/Lara': [50, 10], finished: [20, 0] });
    expect(await integrity()).toMatchObject({ ok: true });

    await db.model('FactorySetting').updateOne({}, { goLiveDate: new Date() });
    const late = await post('/factory/opening', { ...opening, requestId: randomUUID() }).expect(422);
    expect(late.body.code).toBe('FACTORY_ALREADY_LIVE');
  });

  it('lets moderators read and keeps users out', async () => {
    const { _id } = await move('receiving', 'vault', 100);
    const pages = ['lines', 'sections', 'settings', 'balances', 'contents?section=vault', 'movements'];
    for (const [who, status] of [['moderator', 200], ['user', 403]] as const) {
      role = who;
      for (const page of pages) await get(`/factory/${page}`).expect(status);
      await post('/factory/movements/add', body('receiving', 'vault', 1)).expect(403);
      await post(`/factory/movements/${_id}/reverse`, { requestId: randomUUID() }).expect(403);
      await get('/factory/integrity').expect(403);
    }
    role = 'manager';
    await get('/factory/integrity').expect(403);
    await post(`/factory/movements/${_id}/reverse`, { requestId: randomUUID() }).expect(201);
    await post(`/factory/movements/${new Types.ObjectId()}/reverse`, { requestId: randomUUID() }).expect(404);
    expect(await holds()).toEqual({});
  });

  it('still adds up after 1,000 random entries and reversals', async () => {
    const { MovementService } = await import('./movement.service');
    const service = app.get(MovementService);
    let seed = 7;
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const routes = [
      ['receiving', 'vault'], ['vault', 'rolling/rami'], ['rolling/rami', 'bench/rami'], ['bench/rami', 'engraving/lara'],
      ['engraving/lara', 'bench/rami'], ['engraving/lara', 'vault'], ['vault', 'melting'], ['melting', 'vault'],
    ];
    const ids: string[] = [];
    let refusals = 0;
    for (let i = 0; i < 1000; i++) {
      try {
        if (ids.length && random(6) === 0) {
          await service.reverse(ids[random(ids.length)], { requestId: randomUUID() }, null);
          continue;
        }
        const [from, to] = routes[random(routes.length)];
        const counted = ['bench/rami', 'engraving/lara'].includes(from) && random(2);
        const saved = await service.create(
          body(from, to, (random(50_000) + 1) / 1000, {
            ...(from === 'receiving' && { karat: 740 + random(20) }),
            ...(counted && rings(random(9) + 1)),
          }) as any,
          null,
        );
        ids.push(String(saved._id));
      } catch (error) {
        if (!error.code?.startsWith?.('FACTORY_')) throw error;
        refusals++;
      }
    }
    expect(refusals).toBeLessThan(800);
    expect(await integrity()).toEqual({ ok: true, differences: [] });
    const below = await db.model('GoldBalance').countDocuments({ $or: [{ weightMg: { $lt: 0 } }, { pureMg: { $lt: 0 } }, { count: { $lt: 0 } }] });
    expect(below).toBe(0);
  });

  it('reports a balance that was changed by hand', async () => {
    await move('receiving', 'vault', 100);
    await db.model('GoldBalance').updateOne({ section: 'vault' }, { $inc: { weightMg: 5 } });
    expect(await integrity()).toMatchObject({ ok: false, differences: [{ section: 'vault', expected: { weight: 100 }, stored: { weight: 100.005 } }] });
  });

  describe('scripts', () => {
    const script = async (name: string, ...args: string[]) => {
      const env = { ...process.env, DATABASE_HOST: mongo.getUri('test') };
      return run('node', [`scripts/${name}.js`, ...args], { env }).then(
        ({ stdout }) => stdout,
        ({ stderr }) => `failed: ${stderr}`,
      );
    };

    it('factory-reset clears practice entries, but never after go-live', async () => {
      await move('receiving', 'vault', 100);
      expect(await script('factory-reset')).toContain('goldmovements: 1 to delete');
      expect(await holds()).toEqual({ vault: [100, 0] });

      await db.model('FactorySetting').updateOne({}, { goLiveDate: new Date('2027-01-15') });
      expect(await script('factory-reset', '--apply')).toContain('live since 2027-01-15');
      expect(await holds()).toEqual({ vault: [100, 0] });

      await db.model('FactorySetting').updateOne({}, { goLiveDate: null });
      expect(await script('factory-reset', '--apply')).toContain('Done');
      expect(await holds()).toEqual({});
      expect((await move('receiving', 'vault', 1)).no).toBe(1);
    });

    it('migrate-employee-phone allows several employees without a phone', async () => {
      const employees = db.collection('employees');
      await employees.updateMany({}, [{ $set: { phone: { $toString: '$_id' } } }]);
      await employees.updateOne({ name: 'Rami' }, { $set: { phone: '' } });
      await employees.createIndex({ phone: 1 }, { unique: true, name: 'phone_1' });
      const add = (name: string, phone?: string) => post('/employees/add', { name, salary: 1, phone });
      await add('Nour').expect(201);
      await add('Hadi').expect(409);

      expect(await script('migrate-employee-phone')).toContain('phone_1');
      await add('Hadi').expect(409);
      expect(await script('migrate-employee-phone', '--apply')).toContain('Done');
      await add('Hadi').expect(201);
      await add('Maya', '70123456').expect(201);
      await add('Ziad', '70123456').expect(409);
      expect((await employees.findOne({ name: 'Rami' }))!.phone).toBeNull();
    });
  });
});

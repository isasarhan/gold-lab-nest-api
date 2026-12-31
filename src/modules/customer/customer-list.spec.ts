import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import { CustomerModule } from './customer.module';
import { CustomerService } from './customer.service';

jest.setTimeout(60_000);

/** Runs on a real database, because the database does the sorting. */
describe('Customer list order', () => {
  let mongo: MongoMemoryServer;
  let module: TestingModule;
  let service: CustomerService;
  let db: Connection;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    module = await Test.createTestingModule({
      imports: [MongooseModule.forRoot(mongo.getUri('test')), CustomerModule],
    }).compile();
    service = module.get(CustomerService);
    db = module.get(getConnectionToken());
  });

  afterAll(async () => {
    await module?.close();
    await mongo?.stop();
  });

  beforeEach(() => db.collection('customers').deleteMany({}));

  const add = (names: string[]) => db.collection('customers').insertMany(names.map((name) => ({ name })));

  it('ignores capitals and accents', async () => {
    await add(['Zahle Gold', 'nour', 'amal', 'Émile', 'Bekaa']);
    const { data } = await service.findAll({});
    expect(data.map(({ name }) => name)).toEqual(['amal', 'Bekaa', 'Émile', 'nour', 'Zahle Gold']);
  });

  it('shows every customer once across pages when names repeat', async () => {
    await add(Array.from({ length: 25 }, (_, i) => (i % 2 ? 'Nour' : 'nour')));
    const pages = await Promise.all([1, 2, 3].map((page) => service.findAll({}, page, 10)));
    expect(pages.map(({ data }) => data.length)).toEqual([10, 10, 5]);
    expect(new Set(pages.flatMap(({ data }) => data.map(({ id }) => id))).size).toBe(25);
    expect(pages[0]).toMatchObject({ total: 25, pages: 3 });
  });
});

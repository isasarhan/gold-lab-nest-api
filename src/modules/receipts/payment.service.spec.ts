import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { BalanceService } from 'src/modules/balance/balance.service';
import { CustomerPaymentService } from './payment.service';
import { Payment } from './schema/customer-payment.schema';

describe('CustomerPaymentService list', () => {
  const query = { sort: jest.fn(), skip: jest.fn(), limit: jest.fn(), populate: jest.fn(), exec: jest.fn() };
  const model = { find: jest.fn(), countDocuments: jest.fn() };
  let service: CustomerPaymentService;

  beforeEach(async () => {
    jest.resetAllMocks();
    for (const step of [query.sort, query.skip, query.limit, query.populate]) step.mockReturnValue(query);
    query.exec.mockResolvedValue(['record']);
    model.find.mockReturnValue(query);
    model.countDocuments.mockResolvedValue(41);
    const module = await Test.createTestingModule({
      providers: [
        CustomerPaymentService,
        { provide: getModelToken(Payment.name), useValue: model },
        { provide: getConnectionToken(), useValue: {} },
        { provide: BalanceService, useValue: {} },
      ],
    }).compile();
    service = module.get(CustomerPaymentService);
  });

  it('lists every customer, with their names, when none is chosen', async () => {
    const filters = service.filter({ searchTerm: '12' } as any);
    expect(filters).toEqual({ $or: [{ invoiceNb: { $regex: '12', $options: 'i' } }] });

    await expect(service.findAll(filters, 2)).resolves.toEqual({ data: ['record'], total: 41, page: 2, pages: 3 });
    expect(model.find).toHaveBeenCalledWith(filters);
    expect(query.skip).toHaveBeenCalledWith(20);
    expect(query.populate).toHaveBeenCalledWith('customer');
  });

  it('breaks ties by _id, so pages never repeat or skip a record', async () => {
    await service.findAll({});
    expect(query.sort).toHaveBeenCalledWith({ date: -1, createdAt: -1, _id: -1 });
  });
});

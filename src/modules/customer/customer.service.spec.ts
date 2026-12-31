import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { BalanceService } from '../balance/balance.service';
import { CustomerService } from './customer.service';
import { Customer } from './schema/customer.schema';

describe('CustomerService', () => {
  let service: CustomerService;
  let query: Record<string, jest.Mock>;
  let model: { find: jest.Mock; countDocuments: jest.Mock };

  beforeEach(async () => {
    query = {
      collation: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    model = { find: jest.fn(() => query), countDocuments: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerService,
        { provide: getModelToken(Customer.name), useValue: model },
        { provide: BalanceService, useValue: {} },
      ],
    }).compile();

    service = module.get<CustomerService>(CustomerService);
  });

  it('counts only the customers that match the search', async () => {
    // 45 in all, 21 of them match.
    model.countDocuments.mockImplementation((filters?: object) =>
      Promise.resolve(filters && Object.keys(filters).length ? 21 : 45),
    );
    const filters = service.filter({ searchTerm: 'sa' } as any);

    const result = await service.findAll(filters, 2, 20);

    expect(model.find).toHaveBeenCalledWith(filters);
    expect(model.countDocuments).toHaveBeenCalledWith(filters);
    expect(result).toMatchObject({ total: 21, page: 2, pages: 2 });
  });
});

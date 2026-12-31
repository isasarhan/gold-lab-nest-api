import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { EmployeeService } from './employee.service';
import { Employee } from './schema/employee.schema';
import { GoldMovement } from '../factory/schema/gold-movement.schema';

describe('EmployeeService', () => {
  let service: EmployeeService;
  let query: Record<string, jest.Mock>;
  let model: { find: jest.Mock; countDocuments: jest.Mock };

  beforeEach(async () => {
    query = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    model = { find: jest.fn(() => query), countDocuments: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmployeeService,
        { provide: getModelToken(Employee.name), useValue: model },
        { provide: getModelToken(GoldMovement.name), useValue: {} },
      ],
    }).compile();

    service = module.get<EmployeeService>(EmployeeService);
  });

  it('counts only the employees that match the search', async () => {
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

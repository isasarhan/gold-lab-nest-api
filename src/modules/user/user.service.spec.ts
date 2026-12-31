import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { User } from './schema/user.schema';
import { UserService } from './user.service';

describe('UserService', () => {
  it('searches the username, which is the name the list shows', async () => {
    const module = await Test.createTestingModule({
      providers: [UserService, { provide: getModelToken(User.name), useValue: {} }],
    }).compile();

    expect(module.get(UserService).filter({ searchTerm: 'sara' })).toEqual({
      $or: ['username', 'name', 'phone', 'email'].map((field) => ({ [field]: { $regex: 'sara', $options: 'i' } })),
    });
  });
});

import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import { UserService } from '../user/user.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const users = { findByEmail: jest.fn() };
  const originalSecret = process.env.JWT_SECRET;
  let service: AuthService;

  const user = (isApproved?: boolean) => ({
    _id: 'user-id',
    isApproved,
    matchPassword: async (password: string) => password === 'right',
  });

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret';
    const module = await Test.createTestingModule({
      providers: [AuthService, { provide: UserService, useValue: users }],
    }).compile();
    service = module.get(AuthService);
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  it('gives an approved user a token', async () => {
    users.findByEmail.mockResolvedValue(user(true));

    const { token } = await service.signIn('a@b.com', 'right');

    expect(jwt.verify(token, 'test-secret')).toMatchObject({ userId: 'user-id' });
  });

  it.each([false, undefined])('refuses a user whose approval is %s', async (isApproved) => {
    users.findByEmail.mockResolvedValue(user(isApproved));

    await expect(service.signIn('a@b.com', 'right')).rejects.toThrow(ForbiddenException);
  });

  it('does not reveal that an account is waiting when the password is wrong', async () => {
    users.findByEmail.mockResolvedValue(user(false));

    await expect(service.signIn('a@b.com', 'wrong')).rejects.toThrow(UnauthorizedException);
  });

  it('refuses an unknown email', async () => {
    users.findByEmail.mockResolvedValue(null);

    await expect(service.signIn('a@b.com', 'right')).rejects.toThrow(NotFoundException);
  });
});

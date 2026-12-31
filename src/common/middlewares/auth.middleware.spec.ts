import { UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { AuthMiddleware } from './auth.middleware';

describe('AuthMiddleware', () => {
  const secret = 'test-secret';
  const findById = jest.fn();
  const middleware = new AuthMiddleware({ get: () => secret } as any, { findById } as any);

  const run = async (token = jwt.sign({ userId: 'user-id' }, secret)) => {
    const req: any = { headers: { authorization: `Bearer ${token}` } };
    const next = jest.fn();
    const error = await middleware.use(req, {} as any, next).catch((e) => e);
    return { req, next, error };
  };

  beforeEach(() => findById.mockReset());

  it('lets an approved user through', async () => {
    const user = { _id: 'user-id', role: 'user', isApproved: true };
    findById.mockResolvedValue(user);

    const { req, next } = await run();

    expect(findById).toHaveBeenCalledWith('user-id');
    expect(req.user).toBe(user);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is not approved', { _id: 'user-id', role: 'user', isApproved: false }],
    ['is an unapproved super admin', { _id: 'user-id', role: 'admin', isSuperAdmin: true, isApproved: false }],
    ['was deleted', null],
  ])('refuses a valid token when the user %s', async (_, user) => {
    findById.mockResolvedValue(user);

    const { req, next, error } = await run();

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(req.user).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
  });

  it('refuses a bad token', async () => {
    const { next, error } = await run('nonsense');

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(next).not.toHaveBeenCalled();
  });
});

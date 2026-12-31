import { ValidationPipe } from '@nestjs/common';
import { RegisterDto } from './register.dto';

describe('RegisterDto', () => {
  // Same options as main.ts
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const validate = (body: object) => pipe.transform(body, { type: 'body', metatype: RegisterDto });
  const body = { username: 'new', name: 'New User', email: 'new@b.com', password: 'secret1', phone: '+96170111222' };

  it('accepts a normal sign-up', async () => {
    await expect(validate(body)).resolves.toEqual(body);
  });

  it.each([{ role: 'admin' }, { isSuperAdmin: true }, { isApproved: true }])('rejects %j', async (extra) => {
    const [field] = Object.keys(extra);

    await expect(validate({ ...body, ...extra })).rejects.toMatchObject({
      response: { message: [`property ${field} should not exist`] },
    });
  });

  it('still requires a valid email and password', async () => {
    await expect(validate({ ...body, email: 'nope' })).rejects.toThrow();
    await expect(validate({ ...body, password: '123' })).rejects.toThrow();
  });
});

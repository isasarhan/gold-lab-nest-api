import { redact, REDACTED } from './redact';

describe('redact', () => {
  it('replaces sensitive keys at any depth, case-insensitively', () => {
    const input = {
      email: 'a@b.c',
      Password: 'x',
      nested: { accessToken: 't', headers: { Authorization: 'Bearer t', cookie: 'c' } },
      list: [{ jwtSecret: 's', ok: 1 }],
    };

    expect(redact(input)).toEqual({
      email: 'a@b.c',
      Password: REDACTED,
      nested: { accessToken: REDACTED, headers: { Authorization: REDACTED, cookie: REDACTED } },
      list: [{ jwtSecret: REDACTED, ok: 1 }],
    });
  });

  it('does not mutate the input', () => {
    const input = { password: 'x' };
    redact(input);
    expect(input.password).toBe('x');
  });

  it('passes primitives and dates through', () => {
    const date = new Date();
    expect(redact('text')).toBe('text');
    expect(redact(null)).toBeNull();
    expect(redact({ date }).date).toBe(date);
  });
});

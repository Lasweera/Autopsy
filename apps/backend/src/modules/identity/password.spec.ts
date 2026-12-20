import { hashPassword, verifyPassword } from './password.js';

describe('passwords', () => {
  it('verifies the right password only, with a fresh salt each time', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).not.toBe(second);
    expect(first).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('wrong horse battery', first)).toBe(false);
  });

  it('rejects a malformed hash', async () => {
    expect(await verifyPassword('anything', 'plaintext')).toBe(false);
  });
});

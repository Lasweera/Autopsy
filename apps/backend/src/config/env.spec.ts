import { validateEnv } from './env.js';

const DATABASE_URL = 'postgresql://u:p@127.0.0.1:5544/db';

describe('validateEnv', () => {
  it('applies defaults', () => {
    expect(validateEnv({ DATABASE_URL })).toEqual({
      DATABASE_URL,
      PORT: 3100,
      WEB_ORIGIN: 'http://localhost:5200',
      JOB_WORKER: true,
    });
  });

  it('requires a PostgreSQL URL', () => {
    expect(() => validateEnv({})).toThrow('DATABASE_URL');
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x' })).toThrow();
  });

  it('rejects an invalid port', () => {
    expect(() => validateEnv({ DATABASE_URL, PORT: 'abc' })).toThrow('PORT');
  });

  it('rejects a wildcard or malformed web origin', () => {
    for (const WEB_ORIGIN of ['*', 'http://a.test/path', 'a.test']) {
      expect(() => validateEnv({ DATABASE_URL, WEB_ORIGIN })).toThrow(
        'WEB_ORIGIN',
      );
    }
  });
});

import { validateEnv } from './env.js';

const DATABASE_URL = 'postgresql://u:p@127.0.0.1:5544/db';

describe('validateEnv', () => {
  it('keeps experiments off unless asked', () => {
    expect(validateEnv({ DATABASE_URL, EXPERIMENTS: 'on' }).EXPERIMENTS).toBe(
      true,
    );
    expect(() => validateEnv({ DATABASE_URL, EXPERIMENTS: 'yes' })).toThrow(
      /EXPERIMENTS/,
    );
  });

  it('applies defaults', () => {
    expect(validateEnv({ DATABASE_URL })).toEqual({
      DATABASE_URL,
      PORT: 3100,
      WEB_ORIGIN: 'http://localhost:5200',
      JOB_WORKER: true,
      MAIL_FROM: 'Architecture Autopsy <no-reply@localhost>',
      EXPERIMENTS: false,
      EXPERIMENT_RUNNER: false,
      REQUIRE_CONFIRMED_EMAIL: false,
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

  it('accepts an AI address on this machine only', () => {
    const ai = (AI_URL: string) =>
      validateEnv({ DATABASE_URL, AI_URL, AI_MODEL: 'm' });
    expect(ai('http://127.0.0.1:11434').AI_URL).toBe('http://127.0.0.1:11434');
    expect(() => ai('http://example.test')).toThrow('loopback');
    expect(() => ai('http://127.0.0.1.example.test')).toThrow('loopback');
    expect(() => validateEnv({ DATABASE_URL, AI_MODEL: 'm' })).toThrow(
      'together',
    );
  });
});

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** The configured database with `_test` appended, so tests spare real data. */
export function testDatabaseUrl(): string {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.endsWith('_test')) url.pathname += '_test';
  return url.toString();
}

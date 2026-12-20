import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import type { Env } from './config/env.js';

/** Shared by main.ts and the e2e tests so both run the same HTTP setup. */
export function configureApp(app: INestApplication) {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  // Room for a 256 KiB Compose file once it is escaped as JSON.
  (app as NestExpressApplication).useBodyParser('json', { limit: '600kb' });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({ origin: config.get('WEB_ORIGIN', { infer: true }) });
  app.enableShutdownHooks();
  return config;
}

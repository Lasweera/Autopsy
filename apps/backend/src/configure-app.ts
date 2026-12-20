import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { observe } from './common/observability.js';
import { NoNulCharacters, securityHeaders } from './common/security.js';
import type { Env } from './config/env.js';

/** Shared by main.ts and the e2e tests so both run the same HTTP setup. */
export function configureApp(app: INestApplication) {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  // Room for a 256 KiB Compose file once it is escaped as JSON.
  const express = app as NestExpressApplication;
  express.useBodyParser('json', { limit: '600kb' });
  express.disable('x-powered-by');
  app.use(observe);
  app.use(securityHeaders);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new NoNulCharacters(), new StandardSchemaValidationPipe());
  app.enableCors({ origin: config.get('WEB_ORIGIN', { infer: true }) });
  app.enableShutdownHooks();
  return config;
}

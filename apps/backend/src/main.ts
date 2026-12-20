import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';

const app = await NestFactory.create(AppModule);
const config = configureApp(app);
// Loopback only: not yet hardened for a network (blueprint Phase 6).
await app.listen(config.get('PORT', { infer: true }), '127.0.0.1');

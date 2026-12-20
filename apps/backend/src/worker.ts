import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// The job loop on its own, without the HTTP server.
process.env.JOB_WORKER = 'on';
const app = await NestFactory.createApplicationContext(AppModule);
app.enableShutdownHooks();

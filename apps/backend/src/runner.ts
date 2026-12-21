// Runs queued experiments, and nothing else: no HTTP server, no job loop.
// Only this process talks to Docker.
import './runner-env.js';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

const app = await NestFactory.createApplicationContext(AppModule);
app.enableShutdownHooks();

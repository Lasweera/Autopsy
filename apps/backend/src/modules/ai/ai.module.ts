import { Module } from '@nestjs/common';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';

/** Read-only contextual assistance. Off unless a local model is configured. */
@Module({ controllers: [AiController], providers: [AiService] })
export class AiModule {}

import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { AiService } from './ai.service.js';

const Explain = z.strictObject({ key: z.string().min(1).max(300) });

@Controller()
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('ai/status')
  status() {
    return this.ai.status();
  }

  // Each answer occupies the model for seconds.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('investigations/:id/explanations')
  explain(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: Explain }) { key }: z.infer<typeof Explain>,
  ) {
    return this.ai.explain(userId, id, key);
  }
}

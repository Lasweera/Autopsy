import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Public, type Principal } from '../../common/http.js';
import { CollectorService } from './collector.service.js';

const Create = z.strictObject({ label: z.string().trim().min(1).max(80) });
const Anything = z.record(z.string(), z.unknown());

@Controller()
export class CollectorController {
  constructor(private readonly collector: CollectorService) {}

  @Post('projects/:projectId/collector-tokens')
  create(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body({ schema: Create }) { label }: z.infer<typeof Create>,
  ) {
    return this.collector.create(userId, projectId, label);
  }

  @Get('projects/:projectId/collector-tokens')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.collector.list(userId, projectId);
  }

  @Delete('projects/:projectId/collector-tokens/:tokenId')
  @HttpCode(204)
  async revoke(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('tokenId', ParseUUIDPipe) tokenId: string,
  ) {
    await this.collector.revoke(userId, projectId, tokenId);
  }

  /** OTLP/HTTP with a JSON body. Has its own token, never a session. */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('collector/v1/traces')
  @HttpCode(200)
  receive(
    @Headers('authorization') authorization: string | undefined,
    @Body({ schema: Anything }) body: Record<string, unknown>,
  ) {
    const [scheme, token] = authorization?.split(' ') ?? [];
    return this.collector.receive(
      scheme === 'Bearer' ? token : undefined,
      body,
    );
  }
}

import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { JobService } from './job.service.js';

const Run = z.strictObject({
  sharedDependencyMinimum: z.number().int().min(2).max(100).optional(),
});
const Key = z.string().min(1).max(100).optional();

@Controller()
export class JobController {
  constructor(private readonly jobs: JobService) {}

  @Post('versions/:versionId/investigation-jobs')
  @HttpCode(202)
  queue(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: Run }) body: z.infer<typeof Run>,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.jobs.queueInvestigation(
      userId,
      versionId,
      body,
      Key.parse(key?.slice(0, 100) || undefined),
    );
  }

  @Get('jobs/:id')
  get(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.get(userId, id);
  }

  @Post('jobs/:id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.jobs.cancel(userId, id);
  }
}

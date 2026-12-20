import { page, type Page } from '../../common/page.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type Principal } from '../../common/http.js';
import { EvidenceService } from './evidence.service.js';
import { RecordEvidence, RecordTrace } from './schemas.js';
import { TraceService } from './trace.service.js';

@Controller()
export class EvidenceController {
  constructor(
    private readonly evidence: EvidenceService,
    private readonly traces: TraceService,
  ) {}

  @Get('projects/:projectId/evidence')
  listForProject(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query({ schema: page(1000) }) paging: Page,
  ) {
    return this.evidence.listForProject(userId, projectId, paging);
  }

  @Get('versions/:versionId/evidence')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Query({ schema: page(1000) }) paging: Page,
  ) {
    return this.evidence.list(userId, versionId, paging);
  }

  @Post('versions/:versionId/evidence')
  record(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: RecordEvidence }) body: RecordEvidence,
  ) {
    return this.evidence.record(userId, versionId, body);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('versions/:versionId/trace-evidence')
  recordTrace(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: RecordTrace }) { content }: RecordTrace,
  ) {
    return this.traces.record(userId, versionId, content);
  }

  @Post('evidence/:id/retire')
  @HttpCode(200)
  retire(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.evidence.retire(userId, id);
  }
}

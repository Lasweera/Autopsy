import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { EvidenceService } from './evidence.service.js';
import { RecordEvidence } from './schemas.js';

@Controller()
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Get('projects/:projectId/evidence')
  listForProject(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.evidence.listForProject(userId, projectId);
  }

  @Get('versions/:versionId/evidence')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
  ) {
    return this.evidence.list(userId, versionId);
  }

  @Post('versions/:versionId/evidence')
  record(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: RecordEvidence }) body: RecordEvidence,
  ) {
    return this.evidence.record(userId, versionId, body);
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

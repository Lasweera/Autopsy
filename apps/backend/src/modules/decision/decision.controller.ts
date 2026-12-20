import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { DecisionService } from './decision.service.js';
import { DecideStatus, RecordDecision } from './schemas.js';

@Controller()
export class DecisionController {
  constructor(private readonly decisions: DecisionService) {}

  @Get('projects/:projectId/decisions')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.decisions.list(userId, projectId);
  }

  @Post('projects/:projectId/decisions')
  record(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body({ schema: RecordDecision }) body: RecordDecision,
  ) {
    return this.decisions.record(userId, projectId, body);
  }

  @Patch('decisions/:id')
  setStatus(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: DecideStatus }) body: DecideStatus,
  ) {
    return this.decisions.setStatus(userId, id, body);
  }

  @Get('decisions/:id/report')
  report(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.decisions.report(userId, id);
  }
}

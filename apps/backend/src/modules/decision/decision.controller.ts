import { page, type Page } from '../../common/page.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { DecisionService } from './decision.service.js';
import { ReplayService } from './replay.service.js';
import { DecideStatus, RecordDecision, RecordReplay } from './schemas.js';

@Controller()
export class DecisionController {
  constructor(
    private readonly decisions: DecisionService,
    private readonly replays: ReplayService,
  ) {}

  @Get('projects/:projectId/decisions')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query({ schema: page(500) }) paging: Page,
  ) {
    return this.decisions.list(userId, projectId, paging);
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

  /** What a review would find now, without recording one. */
  @Get('decisions/:id/replay')
  preview(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.replays.preview(userId, id);
  }

  @Get('decisions/:id/replays')
  listReplays(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.replays.list(userId, id);
  }

  @Post('decisions/:id/replays')
  replay(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: RecordReplay }) body: RecordReplay,
  ) {
    return this.replays.record(userId, id, body);
  }
}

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
import { RecordAssumption, ReviewAssumption } from './assumption.schemas.js';
import { AssumptionService } from './assumption.service.js';

@Controller()
export class AssumptionController {
  constructor(private readonly assumptions: AssumptionService) {}

  @Get('projects/:projectId/assumptions')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query({ schema: page(1000) }) paging: Page,
  ) {
    return this.assumptions.list(userId, projectId, paging);
  }

  @Post('versions/:versionId/assumptions')
  record(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: RecordAssumption }) body: RecordAssumption,
  ) {
    return this.assumptions.record(userId, versionId, body);
  }

  @Patch('assumptions/:id')
  review(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: ReviewAssumption }) body: ReviewAssumption,
  ) {
    return this.assumptions.review(userId, id, body);
  }
}

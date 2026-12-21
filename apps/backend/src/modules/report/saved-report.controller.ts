import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { page, type Page } from '../../common/page.js';
import { ReportSettingsBody } from '../investigation/report-settings.js';
import { SavedReportService } from './saved-report.service.js';

const Save = z.strictObject({
  kind: z.enum(['INVESTIGATION', 'SCENARIO', 'DECISION']),
  targetId: z.uuid(),
  settings: ReportSettingsBody.optional(),
});

@Controller()
export class SavedReportController {
  constructor(private readonly reports: SavedReportService) {}

  @Post('projects/:projectId/saved-reports')
  save(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body({ schema: Save }) body: z.infer<typeof Save>,
  ) {
    return this.reports.save(userId, projectId, body);
  }

  @Get('projects/:projectId/saved-reports')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query({ schema: page(100) }) paging: Page,
  ) {
    return this.reports.list(userId, projectId, paging);
  }

  /** The same saved copy as a PDF, as JSON with the file in base64. */
  @Get('reports/:reportId/pdf')
  pdf(
    @CurrentUser() { userId }: Principal,
    @Param('reportId', ParseUUIDPipe) reportId: string,
  ) {
    return this.reports.pdf(userId, reportId);
  }

  @Get('reports/:reportId')
  get(
    @CurrentUser() { userId }: Principal,
    @Param('reportId', ParseUUIDPipe) reportId: string,
  ) {
    return this.reports.get(userId, reportId);
  }
}

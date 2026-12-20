import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { ReportService } from './report.service.js';

@Controller('projects/:projectId')
export class ReportController {
  constructor(private readonly reports: ReportService) {}

  @Get('overview')
  overview(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.reports.overview(userId, projectId);
  }

  @Get('reports')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.reports.reports(userId, projectId);
  }
}

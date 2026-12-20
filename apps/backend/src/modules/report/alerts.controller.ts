import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { ReportService } from './report.service.js';

/** What the home screen shows across all of a user's projects. */
@Controller()
export class AlertsController {
  constructor(private readonly reports: ReportService) {}

  @Get('alerts')
  list(@CurrentUser() { userId }: Principal) {
    return this.reports.alerts(userId);
  }

  @Get('recent-investigations')
  recent(@CurrentUser() { userId }: Principal) {
    return this.reports.recentInvestigations(userId);
  }
}

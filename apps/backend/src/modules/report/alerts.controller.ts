import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { ReportService } from './report.service.js';

@Controller('alerts')
export class AlertsController {
  constructor(private readonly reports: ReportService) {}

  @Get()
  list(@CurrentUser() { userId }: Principal) {
    return this.reports.alerts(userId);
  }
}

import { Module } from '@nestjs/common';
import { AlertsController } from './alerts.controller.js';
import { ReportController } from './report.controller.js';
import { ReportService } from './report.service.js';

/** Project summaries and the report library. */
@Module({
  controllers: [ReportController, AlertsController],
  providers: [ReportService],
})
export class ReportModule {}

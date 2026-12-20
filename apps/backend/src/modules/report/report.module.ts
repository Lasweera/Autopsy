import { Module } from '@nestjs/common';
import { DecisionModule } from '../decision/decision.module.js';
import { InvestigationModule } from '../investigation/investigation.module.js';
import { ScenarioModule } from '../scenario/scenario.module.js';
import { AlertsController } from './alerts.controller.js';
import { ReportController } from './report.controller.js';
import { ReportService } from './report.service.js';
import { SavedReportController } from './saved-report.controller.js';
import { SavedReportService } from './saved-report.service.js';

/** Project summaries, the report library and saved copies. */
@Module({
  imports: [InvestigationModule, DecisionModule, ScenarioModule],
  controllers: [ReportController, AlertsController, SavedReportController],
  providers: [ReportService, SavedReportService],
})
export class ReportModule {}

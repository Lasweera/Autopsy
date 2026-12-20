import { Module } from '@nestjs/common';
import { InvestigationController } from './investigation.controller.js';
import { InvestigationService } from './investigation.service.js';
import { JobController } from './job.controller.js';
import { JobService } from './job.service.js';

/** Run orchestration, findings and rule versions. */
@Module({
  controllers: [InvestigationController, JobController],
  providers: [InvestigationService, JobService],
})
export class InvestigationModule {}

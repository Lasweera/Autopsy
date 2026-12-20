import { Module } from '@nestjs/common';
import { InvestigationController } from './investigation.controller.js';
import { InvestigationService } from './investigation.service.js';
import { JobController } from './job.controller.js';
import { JobService } from './job.service.js';
import { PolicyController } from './policy.controller.js';
import { PolicyService } from './policy.service.js';

/** Run orchestration, findings and rule versions. */
@Module({
  controllers: [InvestigationController, JobController, PolicyController],
  providers: [InvestigationService, JobService, PolicyService],
  exports: [InvestigationService],
})
export class InvestigationModule {}

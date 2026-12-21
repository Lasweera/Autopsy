import { Module } from '@nestjs/common';
import { ExperimentController } from './experiment.controller.js';
import { ExperimentRunner } from './experiment.runner.js';
import { ExperimentService } from './experiment.service.js';

/** Approval, sandbox policy, observations and cleanup audit. */
@Module({
  controllers: [ExperimentController],
  providers: [ExperimentService, ExperimentRunner],
})
export class ExperimentModule {}

import { Module } from '@nestjs/common';
import { DecisionController } from './decision.controller.js';
import { DecisionService } from './decision.service.js';
import { ReplayService } from './replay.service.js';

/** Decision records: context, alternatives, consequences and review. */
@Module({
  controllers: [DecisionController],
  providers: [DecisionService, ReplayService],
  exports: [DecisionService],
})
export class DecisionModule {}

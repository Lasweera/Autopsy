import { Module } from '@nestjs/common';
import { DecisionController } from './decision.controller.js';
import { DecisionService } from './decision.service.js';

/** Decision records: context, alternatives, consequences and review. */
@Module({ controllers: [DecisionController], providers: [DecisionService] })
export class DecisionModule {}

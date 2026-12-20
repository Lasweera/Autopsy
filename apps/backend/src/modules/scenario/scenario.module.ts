import { Module } from '@nestjs/common';
import { ArchitectureModule } from '../architecture/architecture.module.js';
import { ScenarioController } from './scenario.controller.js';
import { ScenarioService } from './scenario.service.js';

/** Scenario changes, baseline comparison and simulation requests. */
@Module({
  imports: [ArchitectureModule],
  controllers: [ScenarioController],
  providers: [ScenarioService],
  exports: [ScenarioService],
})
export class ScenarioModule {}

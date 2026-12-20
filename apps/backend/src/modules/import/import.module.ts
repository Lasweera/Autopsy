import { Module } from '@nestjs/common';
import { ArchitectureModule } from '../architecture/architecture.module.js';
import { ImportController } from './import.controller.js';
import { ImportService } from './import.service.js';

/** Upload handling, parser selection, normalization and diagnostics. */
@Module({
  imports: [ArchitectureModule],
  controllers: [ImportController],
  providers: [ImportService],
})
export class ImportModule {}

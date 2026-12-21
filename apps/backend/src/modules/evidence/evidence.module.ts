import { AssumptionController } from './assumption.controller.js';
import { AssumptionService } from './assumption.service.js';
import { Module } from '@nestjs/common';
import { CollectorController } from './collector.controller.js';
import { CollectorService } from './collector.service.js';
import { EvidenceController } from './evidence.controller.js';
import { EvidenceService } from './evidence.service.js';
import { TraceService } from './trace.service.js';

/** Evidence records, provenance, status and linking. */
@Module({
  controllers: [EvidenceController, AssumptionController, CollectorController],
  providers: [
    EvidenceService,
    AssumptionService,
    TraceService,
    CollectorService,
  ],
})
export class EvidenceModule {}

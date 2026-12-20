import { AssumptionController } from './assumption.controller.js';
import { AssumptionService } from './assumption.service.js';
import { Module } from '@nestjs/common';
import { EvidenceController } from './evidence.controller.js';
import { EvidenceService } from './evidence.service.js';
import { TraceService } from './trace.service.js';

/** Evidence records, provenance, status and linking. */
@Module({
  controllers: [EvidenceController, AssumptionController],
  providers: [EvidenceService, AssumptionService, TraceService],
})
export class EvidenceModule {}

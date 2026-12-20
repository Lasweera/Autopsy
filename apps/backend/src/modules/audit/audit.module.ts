import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';

/** Security-relevant event trail. */
@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}

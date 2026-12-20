import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { WorkspaceModule } from './modules/workspace/workspace.module.js';
import { ProjectModule } from './modules/project/project.module.js';
import { ArchitectureModule } from './modules/architecture/architecture.module.js';
import { ImportModule } from './modules/import/import.module.js';
import { EvidenceModule } from './modules/evidence/evidence.module.js';
import { InvestigationModule } from './modules/investigation/investigation.module.js';
import { ScenarioModule } from './modules/scenario/scenario.module.js';
import { ExperimentModule } from './modules/experiment/experiment.module.js';
import { DecisionModule } from './modules/decision/decision.module.js';
import { ReportModule } from './modules/report/report.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { AuditModule } from './modules/audit/audit.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(import.meta.dirname, '../../../.env'),
      validate: validateEnv,
    }),
    DatabaseModule,
    HealthModule,
    IdentityModule,
    WorkspaceModule,
    ProjectModule,
    ArchitectureModule,
    ImportModule,
    EvidenceModule,
    InvestigationModule,
    ScenarioModule,
    ExperimentModule,
    DecisionModule,
    ReportModule,
    AiModule,
    AuditModule,
  ],
})
export class AppModule {}

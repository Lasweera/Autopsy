import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service.js';
import { WorkspaceController } from './workspace.controller.js';

/** Workspace membership, role enforcement and tenant-scoped access. */
@Global()
@Module({
  controllers: [WorkspaceController],
  providers: [AccessService],
  exports: [AccessService],
})
export class WorkspaceModule {}

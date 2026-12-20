import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';
import { WorkspaceController } from './workspace.controller.js';

/** Workspace membership, role enforcement and tenant-scoped access. */
@Global()
@Module({
  controllers: [WorkspaceController, MembersController],
  providers: [AccessService, MembersService],
  exports: [AccessService],
})
export class WorkspaceModule {}

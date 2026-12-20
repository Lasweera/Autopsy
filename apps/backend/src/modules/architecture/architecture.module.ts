import { Module } from '@nestjs/common';
import { ArchitectureController } from './architecture.controller.js';
import { ArchitectureRepository } from './architecture.repository.js';
import { GraphCommandsService } from './graph-commands.service.js';
import { LayoutService } from './layout.service.js';
import { VersionService } from './version.service.js';

/** Version snapshots, nodes, edges and graph retrieval. */
@Module({
  controllers: [ArchitectureController],
  providers: [
    LayoutService,
    ArchitectureRepository,
    VersionService,
    GraphCommandsService,
  ],
  exports: [VersionService],
})
export class ArchitectureModule {}

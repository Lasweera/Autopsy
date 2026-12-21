import { page, type Page } from '../../common/page.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { GraphCommandsService } from './graph-commands.service.js';
import {
  CreateDraft,
  CreateEdge,
  CreateNode,
  SaveLayout,
  UpdateEdge,
  UpdateNode,
} from './schemas.js';
import { LayoutService } from './layout.service.js';
import { VersionService } from './version.service.js';

const Drift = z.strictObject({ baselineId: z.uuid().optional() });
const Id = (name: string) => Param(name, ParseUUIDPipe);

@Controller()
export class ArchitectureController {
  constructor(
    private readonly versions: VersionService,
    private readonly commands: GraphCommandsService,
    private readonly layouts: LayoutService,
  ) {}

  @Get('projects/:projectId/versions')
  list(
    @CurrentUser() { userId }: Principal,
    @Id('projectId') projectId: string,
    @Query({ schema: page(100) }) paging: Page,
  ) {
    return this.versions.list(userId, projectId, paging);
  }

  @Post('projects/:projectId/versions')
  createDraft(
    @CurrentUser() { userId }: Principal,
    @Id('projectId') projectId: string,
    @Body({ schema: CreateDraft }) body: CreateDraft,
  ) {
    return this.versions.createDraft(userId, projectId, body);
  }

  @Get('versions/:versionId/graph')
  graph(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.versions.graph(userId, versionId);
  }

  /** What this version says that the published baseline does not. */
  @Get('versions/:versionId/drift')
  drift(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Query({ schema: Drift }) { baselineId }: z.infer<typeof Drift>,
  ) {
    return this.versions.drift(userId, versionId, baselineId);
  }

  @Get('versions/:versionId/availability')
  availability(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.versions.availability(userId, versionId);
  }

  @Get('versions/:versionId/layout')
  layout(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.layouts.get(userId, versionId);
  }

  @Put('versions/:versionId/layout')
  @HttpCode(204)
  saveLayout(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Body({ schema: SaveLayout }) body: SaveLayout,
  ) {
    return this.layouts.save(userId, versionId, body);
  }

  @Get('versions/:versionId/diagnostics')
  diagnostics(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.versions.diagnostics(userId, versionId);
  }

  @Post('versions/:versionId/publish')
  @HttpCode(200)
  publish(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.versions.publish(userId, versionId);
  }

  @Delete('versions/:versionId')
  @HttpCode(204)
  discard(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
  ) {
    return this.versions.discard(userId, versionId);
  }

  @Post('versions/:versionId/nodes')
  addNode(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Body({ schema: CreateNode }) body: CreateNode,
  ) {
    return this.commands.addNode(userId, versionId, body);
  }

  @Patch('versions/:versionId/nodes/:nodeId')
  updateNode(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Id('nodeId') nodeId: string,
    @Body({ schema: UpdateNode }) body: UpdateNode,
  ) {
    return this.commands.updateNode(userId, versionId, nodeId, body);
  }

  @Delete('versions/:versionId/nodes/:nodeId')
  @HttpCode(204)
  removeNode(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Id('nodeId') nodeId: string,
  ) {
    return this.commands.removeNode(userId, versionId, nodeId);
  }

  @Post('versions/:versionId/edges')
  addEdge(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Body({ schema: CreateEdge }) body: CreateEdge,
  ) {
    return this.commands.addEdge(userId, versionId, body);
  }

  @Patch('versions/:versionId/edges/:edgeId')
  updateEdge(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Id('edgeId') edgeId: string,
    @Body({ schema: UpdateEdge }) body: UpdateEdge,
  ) {
    return this.commands.updateEdge(userId, versionId, edgeId, body);
  }

  @Delete('versions/:versionId/edges/:edgeId')
  @HttpCode(204)
  removeEdge(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Id('edgeId') edgeId: string,
  ) {
    return this.commands.removeEdge(userId, versionId, edgeId);
  }
}

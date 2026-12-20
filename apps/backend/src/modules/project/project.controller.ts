import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { ProjectService } from './project.service.js';

const name = z.string().trim().min(1).max(120);
const description = z.string().max(2000);
const Create = z.strictObject({
  workspaceId: z.uuid(),
  name,
  description: description.optional(),
});
const Update = z.strictObject({
  name: name.optional(),
  description: description.nullable().optional(),
  archived: z.boolean().optional(),
});
const Page = z.strictObject({
  workspaceId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

@Controller('projects')
export class ProjectController {
  constructor(private readonly projects: ProjectService) {}

  @Get()
  list(
    @CurrentUser() { userId }: Principal,
    @Query({ schema: Page }) page: z.infer<typeof Page>,
  ) {
    const { workspaceId, limit, offset } = page;
    return this.projects.list(userId, workspaceId, limit, offset);
  }

  @Post()
  create(
    @CurrentUser() { userId }: Principal,
    @Body({ schema: Create }) body: z.infer<typeof Create>,
  ) {
    return this.projects.create(userId, body);
  }

  @Get(':id')
  get(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projects.get(userId, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: Update }) body: z.infer<typeof Update>,
  ) {
    return this.projects.update(userId, id, body);
  }
}

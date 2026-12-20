import { page, type Page } from '../../common/page.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IMPORT_FORMATS, MAX_BYTES } from '@autopsy/import-engine';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { ImportService } from './import.service.js';

const Import = z.strictObject({
  format: z.enum(IMPORT_FORMATS),
  // A label only. It is never used as a path.
  fileName: z
    .string()
    .regex(/^[\w][\w. -]{0,120}$/, 'A plain file name, without folders'),
  content: z.string().min(1).max(MAX_BYTES),
});

@Controller()
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  // Each import starts a parser thread.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('projects/:projectId/imports')
  create(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body({ schema: Import }) body: z.infer<typeof Import>,
  ) {
    return this.imports.importFile(userId, projectId, body);
  }

  @Get('projects/:projectId/imports')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query({ schema: page(50) }) paging: Page,
  ) {
    return this.imports.list(userId, projectId, paging);
  }

  @Get('imports/:id')
  get(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.imports.get(userId, id);
  }
}

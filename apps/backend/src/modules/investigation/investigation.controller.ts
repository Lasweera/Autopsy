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
import { SEVERITIES } from '@autopsy/analysis-engine';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { InvestigationService } from './investigation.service.js';
import { ReportSettingsQuery } from './report-settings.js';

const Run = z.strictObject({
  sharedDependencyMinimum: z.number().int().min(2).max(100).optional(),
});
const Page = z.strictObject({
  severity: z.enum(SEVERITIES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
const Impact = z.strictObject({ nodeId: z.uuid() });

@Controller()
export class InvestigationController {
  constructor(private readonly investigations: InvestigationService) {}

  @Post('versions/:versionId/investigations')
  run(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body({ schema: Run }) body: z.infer<typeof Run>,
  ) {
    return this.investigations.run(userId, versionId, body);
  }

  @Get('versions/:versionId/investigations')
  list(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Query({ schema: page(50) }) paging: Page,
  ) {
    return this.investigations.list(userId, versionId, paging);
  }

  @Get('versions/:versionId/impact')
  impact(
    @CurrentUser() { userId }: Principal,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Query({ schema: Impact }) { nodeId }: z.infer<typeof Impact>,
  ) {
    return this.investigations.impact(userId, versionId, nodeId);
  }

  @Get('investigations/:id')
  get(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.investigations.get(userId, id);
  }

  @Get('investigations/:id/report')
  report(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: ReportSettingsQuery })
    settings: z.infer<typeof ReportSettingsQuery>,
  ) {
    return this.investigations.report(userId, id, settings);
  }

  @Get('investigations/:id/findings')
  findings(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: Page }) page: z.infer<typeof Page>,
  ) {
    const { severity, limit, offset } = page;
    return this.investigations.findings(userId, id, severity, limit, offset);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { page, type Page } from '../../common/page.js';
import { ExperimentService } from './experiment.service.js';
import { Parameters, TEMPLATES } from './templates.js';

const Request = z.strictObject({
  edgeId: z.uuid(),
  template: z.enum(TEMPLATES),
  parameters: Parameters.default(Parameters.parse({})),
});

const Id = (name: string) => Param(name, ParseUUIDPipe);

@Controller()
export class ExperimentController {
  constructor(private readonly experiments: ExperimentService) {}

  @Get('experiments/status')
  status() {
    return this.experiments.status();
  }

  @Post('versions/:versionId/experiments')
  request(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Body({ schema: Request }) body: z.infer<typeof Request>,
  ) {
    return this.experiments.request(userId, versionId, body);
  }

  @Get('projects/:projectId/experiments')
  list(
    @CurrentUser() { userId }: Principal,
    @Id('projectId') projectId: string,
    @Query({ schema: page(100) }) paging: Page,
  ) {
    return this.experiments.list(userId, projectId, paging);
  }

  @Get('experiments/:id')
  get(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.experiments.get(userId, id);
  }

  @Post('experiments/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.experiments.approve(userId, id);
  }

  @Post('experiments/:id/reject')
  @HttpCode(200)
  reject(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.experiments.reject(userId, id);
  }

  @Post('experiments/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.experiments.cancel(userId, id);
  }
}

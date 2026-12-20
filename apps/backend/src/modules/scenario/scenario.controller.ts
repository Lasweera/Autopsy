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
import { CurrentUser, type Principal } from '../../common/http.js';
import { ScenarioService } from './scenario.service.js';
import { CreateScenario } from './schemas.js';

const Id = (name: string) => Param(name, ParseUUIDPipe);

@Controller()
export class ScenarioController {
  constructor(private readonly scenarios: ScenarioService) {}

  @Post('versions/:versionId/scenarios')
  create(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Body({ schema: CreateScenario }) body: CreateScenario,
  ) {
    return this.scenarios.create(userId, versionId, body);
  }

  @Get('versions/:versionId/scenarios')
  list(
    @CurrentUser() { userId }: Principal,
    @Id('versionId') versionId: string,
    @Query({ schema: page(100) }) paging: Page,
  ) {
    return this.scenarios.list(userId, versionId, paging);
  }

  @Post('scenarios/:id/simulations')
  run(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.scenarios.run(userId, id);
  }

  @Post('scenarios/:id/draft')
  accept(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.scenarios.accept(userId, id);
  }

  @Get('simulations/:id')
  get(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.scenarios.simulation(userId, id);
  }

  @Get('simulations/:id/report')
  report(@CurrentUser() { userId }: Principal, @Id('id') id: string) {
    return this.scenarios.report(userId, id);
  }
}

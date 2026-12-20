import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentUser, type Principal } from '../../common/http.js';
import { CreatePolicy } from './policy.schemas.js';
import { PolicyService } from './policy.service.js';

@Controller('projects/:projectId/policies')
export class PolicyController {
  constructor(private readonly policies: PolicyService) {}

  @Get()
  list(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.policies.list(userId, projectId);
  }

  @Post()
  create(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body({ schema: CreatePolicy }) body: CreatePolicy,
  ) {
    return this.policies.create(userId, projectId, body);
  }

  @Delete(':policyId')
  @HttpCode(204)
  retire(
    @CurrentUser() { userId }: Principal,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('policyId', ParseUUIDPipe) policyId: string,
  ) {
    return this.policies.retire(userId, projectId, policyId);
  }
}

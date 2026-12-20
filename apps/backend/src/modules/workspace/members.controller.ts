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
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, type Principal } from '../../common/http.js';
import { MembersService } from './members.service.js';

const role = z.enum(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);
const Add = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  role,
});
const SetRole = z.strictObject({ role });

@Controller('workspaces/:id/members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  list(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.members.list(userId, id);
  }

  /** Limited because the answer tells whether an email has an account. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  add(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: Add }) body: z.infer<typeof Add>,
  ) {
    return this.members.add(userId, id, body.email, body.role);
  }

  @Patch(':userId')
  setRole(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) member: string,
    @Body({ schema: SetRole }) body: z.infer<typeof SetRole>,
  ) {
    return this.members.setRole(userId, id, member, body.role);
  }

  @Delete(':userId')
  @HttpCode(204)
  remove(
    @CurrentUser() { userId }: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) member: string,
  ) {
    return this.members.remove(userId, id, member);
  }
}

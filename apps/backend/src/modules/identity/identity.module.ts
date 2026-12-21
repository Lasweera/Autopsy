import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { IdentityRepository } from './identity.repository.js';
import { IdentityService } from './identity.service.js';
import { Mailer } from './mailer.js';

/** Authentication, sessions, account lifecycle and role checks. */
@Module({
  // Per client address and route, held in memory. Sensitive routes set less.
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }])],
  controllers: [AuthController],
  providers: [
    IdentityRepository,
    IdentityService,
    Mailer,
    // In this order: a flood is refused before any session lookup.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class IdentityModule {}

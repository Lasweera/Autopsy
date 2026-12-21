import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Public, type Principal } from '../../common/http.js';
import { IdentityService } from './identity.service.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const newPassword = z.string().min(12).max(128);
const ChangePassword = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword,
});
const Register = z.strictObject({
  email,
  password: newPassword,
});
const Login = z.strictObject({ email, password: z.string().min(1).max(128) });

const Reset = z.strictObject({ email });
const ConfirmReset = z.strictObject({
  code: z.string().min(10).max(80),
  newPassword,
});
const Confirm = z.strictObject({ code: z.string().min(10).max(80) });

/** Slows password guessing and mass sign-up. */
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly identity: IdentityService) {}

  @Public()
  @Throttle(STRICT)
  @Post('register')
  register(@Body({ schema: Register }) body: z.infer<typeof Register>) {
    return this.identity.register(body.email, body.password);
  }

  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(200)
  login(@Body({ schema: Login }) body: z.infer<typeof Login>) {
    return this.identity.login(body.email, body.password);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@CurrentUser() principal: Principal) {
    return this.identity.logout(principal);
  }

  @Throttle(STRICT)
  @Post('password')
  @HttpCode(204)
  password(
    @CurrentUser() principal: Principal,
    @Body({ schema: ChangePassword }) body: z.infer<typeof ChangePassword>,
  ) {
    return this.identity.changePassword(
      principal,
      body.currentPassword,
      body.newPassword,
    );
  }

  @Get('me')
  me(@CurrentUser() principal: Principal) {
    return this.identity.me(principal);
  }

  @Public()
  @Throttle(STRICT)
  @Post('password-reset/request')
  @HttpCode(204)
  requestReset(@Body({ schema: Reset }) body: z.infer<typeof Reset>) {
    return this.identity.requestReset(body.email);
  }

  @Public()
  @Throttle(STRICT)
  @Post('password-reset/confirm')
  @HttpCode(204)
  confirmReset(
    @Body({ schema: ConfirmReset }) body: z.infer<typeof ConfirmReset>,
  ) {
    return this.identity.confirmReset(body.code, body.newPassword);
  }

  @Throttle(STRICT)
  @Post('email-verification/request')
  @HttpCode(204)
  requestVerification(@CurrentUser() principal: Principal) {
    return this.identity.requestVerification(principal);
  }

  @Public()
  @Throttle(STRICT)
  @Post('email-verification/confirm')
  @HttpCode(204)
  confirmVerification(
    @Body({ schema: Confirm }) body: z.infer<typeof Confirm>,
  ) {
    return this.identity.confirmVerification(body.code);
  }

  @Post('logout-all')
  @HttpCode(204)
  logoutAll(@CurrentUser() principal: Principal) {
    return this.identity.logoutAll(principal);
  }
}

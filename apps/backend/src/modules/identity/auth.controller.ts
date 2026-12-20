import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Public, type Principal } from '../../common/http.js';
import { IdentityService } from './identity.service.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const Register = z.strictObject({
  email,
  password: z.string().min(12).max(128),
});
const Login = z.strictObject({ email, password: z.string().min(1).max(128) });

@Controller('auth')
export class AuthController {
  constructor(private readonly identity: IdentityService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('register')
  register(@Body({ schema: Register }) body: z.infer<typeof Register>) {
    return this.identity.register(body.email, body.password);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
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
}

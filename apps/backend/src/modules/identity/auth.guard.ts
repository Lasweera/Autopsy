import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, type Principal } from '../../common/http.js';
import { IdentityService } from './identity.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: IdentityService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      principal?: Principal;
    }>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    const principal =
      scheme === 'Bearer' && token
        ? await this.identity.authenticate(token)
        : null;
    if (!principal) throw new UnauthorizedException('Sign in first');
    request.principal = principal;
    return true;
  }
}

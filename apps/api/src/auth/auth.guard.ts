import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { TokenService } from './token.service';
import type { Principal, PrincipalKind } from './principal';

export const AUTH_KINDS = 'auth:kinds';
/** 허용 주체 종류. 비우면 로그인 불필요(optional). */
export const Auth = (...kinds: PrincipalKind[]) => SetMetadata(AUTH_KINDS, kinds);
export const Public = () => SetMetadata(AUTH_KINDS, null);

export type AuthedRequest = Request & { principal?: Principal; requestId?: string };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService, private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const kinds = this.reflector.getAllAndOverride<PrincipalKind[] | null | undefined>(AUTH_KINDS, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const principal = token ? this.tokens.verify(token) : null;
    if (principal) req.principal = principal;
    if (kinds === null || kinds === undefined) return true; // Public 또는 미지정: 선택 인증
    if (!principal) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: '로그인이 필요해요' });
    if (kinds.length > 0 && !kinds.includes(principal.kind)) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: '이 작업에 맞는 인증이 아니에요' });
    }
    return true;
  }
}

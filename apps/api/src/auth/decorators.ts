import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { MemberRequest } from './business-member.guard';

export const CurrentPrincipal = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<MemberRequest>().principal;
});
export const CurrentMember = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<MemberRequest>().member!;
});
export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => {
  const req = ctx.switchToHttp().getRequest<MemberRequest>();
  return (req.header('x-forwarded-for')?.split(',')[0]?.trim()) || req.ip;
});

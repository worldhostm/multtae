import type { BusinessRole, PlatformRole } from '@multtae/shared';

export type Principal =
  | { kind: 'user'; userId: string; role: PlatformRole; phone: string }
  | { kind: 'guest'; phone: string; sessionId: string }
  | { kind: 'booking'; bookingId: string; phone: string };

export type PrincipalKind = Principal['kind'];

export interface MemberContext {
  businessId: string;
  role: BusinessRole;
  userId: string;
}

export const ROLE_RANK: Record<BusinessRole, number> = { STAFF: 1, MANAGER: 2, OWNER: 3 };

/** 멱등 키 범위 (7.3) */
export function principalScope(p: Principal, member?: MemberContext): string {
  if (member) return `business:${member.businessId}:user:${member.userId}`;
  switch (p.kind) {
    case 'user': return `user:${p.userId}`;
    case 'guest': return `guest:${p.phone}`;
    case 'booking': return `booking:${p.bookingId}`;
  }
}

export function actorTypeOf(p: Principal, member?: MemberContext): 'CUSTOMER' | 'OWNER' | 'STAFF' {
  if (member) return member.role === 'STAFF' ? 'STAFF' : 'OWNER';
  return 'CUSTOMER';
}

export function actorIdOf(p: Principal): string | null {
  return p.kind === 'user' ? p.userId : null;
}

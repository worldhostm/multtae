import type { Principal } from '../../auth/principal';
import { forbidden } from '../../common/errors/domain.error';

/** 11.1·7.3: 예약 소유권. 게스트 세션은 같은 전화번호의 예약만, booking 토큰은 해당 예약만 */
export function assertBookingAccess(p: Principal | undefined, b: { id: string; userId: string | null; guestPhone: string }) {
  if (!p) throw forbidden('로그인이 필요해요');
  const ok =
    (p.kind === 'user' && (b.userId === p.userId || b.guestPhone === p.phone)) ||
    (p.kind === 'guest' && b.guestPhone === p.phone) ||
    (p.kind === 'booking' && p.bookingId === b.id);
  if (!ok) throw forbidden('이 예약에 접근할 수 없어요');
}

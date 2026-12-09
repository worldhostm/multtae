import { useMutation, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@multtae/api-client';
import { api } from './api';
import type { BookingView } from './types';

/** 승인·거절·취소·노쇼·완료: 멱등 키는 호출 시 1회 생성, 네트워크 오류 재시도 시 재사용 */
export function useBookingAction() {
  const qc = useQueryClient();
  const keys = new Map<string, string>();
  const keyFor = (k: string) => { let v = keys.get(k); if (!v) { v = newIdempotencyKey(); keys.set(k, v); } return v; };
  const m = useMutation({
    mutationFn: async (p: { id: string; action: 'approve' | 'reject' | 'cancel' | 'no-show' | 'complete'; body?: Record<string, unknown> }) => {
      const r = await api.post<BookingView>(`/owner/bookings/${p.id}/${p.action}`, p.body ?? {}, { idempotencyKey: keyFor(`${p.id}:${p.action}`) });
      keys.delete(`${p.id}:${p.action}`);
      return r;
    },
    onSuccess: (b) => {
      void qc.invalidateQueries({ queryKey: ['today'] });
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      void qc.invalidateQueries({ queryKey: ['booking', b.id] });
      void qc.invalidateQueries({ queryKey: ['calendar'] });
    },
  });
  return m;
}

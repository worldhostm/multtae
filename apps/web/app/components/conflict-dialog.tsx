'use client';
import { Button } from '@multtae/ui';
import { ConfirmDialog } from './ui';

/** 6.2 SEAT_CONFLICT 다이얼로그: 남은 자리로 재시도 또는 다른 날짜 */
export function ConflictDialog({ remaining, onRetry, onClose }: { remaining: number | null; onRetry: (party: number) => void; onClose: () => void }) {
  if (remaining === null) return null;
  if (remaining <= 0) return <ConfirmDialog open title="방금 마감되었어요" body="다른 분이 먼저 예약을 끝냈어요. 다른 날짜를 골라 주세요." confirmLabel="다른 날짜 보기" onConfirm={onClose} onClose={onClose} />;
  return (
    <ConfirmDialog open title="방금 다른 분이 먼저 예약했어요" body={<div className="space-y-3"><p>지금은 <strong>{remaining}자리</strong> 남았어요.</p><Button variant="ghost" size="md" onClick={onClose}>다른 날짜 보기</Button></div>} confirmLabel={`${remaining}명으로 예약`} onConfirm={() => onRetry(remaining)} onClose={onClose} />
  );
}

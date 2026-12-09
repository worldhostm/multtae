import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { API_ORIGIN, tokenStore } from './api';

let socket: Socket | null = null;
let joinedRoom: string | null = null;

/** 8.1 business 룸: booking.created/updated → 목록 갱신 + 탭 제목 */
export function useBusinessRealtime(businessId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!businessId) return;
    try {
      if (!socket) socket = io(API_ORIGIN, { auth: { token: tokenStore.get() }, autoConnect: true, reconnection: true });
      const room = `business:${businessId}`;
      const join = () => { socket!.emit('join', { room }); joinedRoom = room; };
      if (socket.connected) join();
      socket.on('connect', join);
      let unseen = 0;
      const title = document.title.replace(/^\(\d+\) /, '');
      const onChange = (ev: { bookingId: string; status: string }) => {
        void qc.invalidateQueries({ queryKey: ['today'] });
        void qc.invalidateQueries({ queryKey: ['bookings'] });
        void qc.invalidateQueries({ queryKey: ['calendar'] });
        void qc.invalidateQueries({ queryKey: ['booking', ev.bookingId] });
        if (!document.hasFocus()) { unseen += 1; document.title = `(${unseen}) 새 예약 · ${title}`; }
      };
      const onFocus = () => { unseen = 0; document.title = title; void qc.invalidateQueries(); };
      socket.on('booking.created', onChange);
      socket.on('booking.updated', onChange);
      window.addEventListener('focus', onFocus);
      return () => {
        socket?.off('connect', join); socket?.off('booking.created', onChange); socket?.off('booking.updated', onChange);
        window.removeEventListener('focus', onFocus);
        if (joinedRoom) socket?.emit('leave', { room: joinedRoom });
        joinedRoom = null;
      };
    } catch { return; }
  }, [businessId, qc]);
}

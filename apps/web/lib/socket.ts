'use client';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_ORIGIN, session } from './api';

let socket: Socket | null = null;
function get(token: string | null) {
  if (!socket) socket = io(API_ORIGIN, { auth: token ? { token } : undefined, autoConnect: true, reconnection: true });
  return socket;
}

/** 8.1 룸 구독. schedule 룸은 공개, booking 룸은 토큰 필요 */
function useRoom(room: string | null, token: string | null, events: string[], onEvent: (data: Record<string, unknown>) => void) {
  useEffect(() => {
    if (!room) return;
    try {
      const s = get(token);
      const join = () => s.emit('join', { room });
      if (s.connected) join();
      s.on('connect', join);
      for (const ev of events) s.on(ev, onEvent);
      return () => { s.off('connect', join); for (const ev of events) s.off(ev, onEvent); s.emit('leave', { room }); };
    } catch { return; }
  }, [room, token]);
}
export function useScheduleRealtime(scheduleId: string | null, onChange: (d: { scheduleId: string; remaining: number }) => void) {
  useRoom(scheduleId ? `schedule:${scheduleId}` : null, null, ['availability.changed'], onChange as (d: Record<string, unknown>) => void);
}
export function useBookingRealtime(bookingId: string | null, onChange: (d: { bookingId: string; status: string }) => void) {
  useRoom(bookingId ? `booking:${bookingId}` : null, bookingId ? session.tokenFor(bookingId) : null, ['status.changed'], onChange as (d: Record<string, unknown>) => void);
}

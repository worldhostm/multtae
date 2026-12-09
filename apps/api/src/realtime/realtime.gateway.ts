import { Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../prisma/prisma.service';
import { OutboxService } from '../outbox/outbox.service';
import type { Principal } from '../auth/principal';

interface EmitJob { room: string; event: string; data: Record<string, unknown>; eventId?: string }

/**
 * 8.1 Socket.IO 룸. 이벤트는 DB 커밋 후 outbox(REALTIME_EMIT)에서 발행한다.
 * 공개 일정 룸은 비로그인 허용(공개 필드만), 업체·예약 룸은 소속/소유권 검증.
 */
@WebSocketGateway({ cors: { origin: (process.env.WEB_ORIGIN ?? '').split(',').concat(process.env.OWNER_ORIGIN ?? '').filter(Boolean), credentials: true }, path: '/socket.io' })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private readonly log = new Logger(RealtimeGateway.name);

  constructor(private readonly tokens: TokenService, private readonly prisma: PrismaService, outbox: OutboxService) {
    outbox.register('REALTIME_EMIT', async (p: EmitJob) => {
      this.server?.to(p.room).emit(p.event, { ...p.data, eventId: p.eventId });
    });
  }

  handleConnection(client: Socket) {
    const token = (client.handshake.auth?.token as string | undefined) ?? (client.handshake.headers.authorization?.toString().replace(/^Bearer /, ''));
    const principal = token ? this.tokens.verify(token) : null;
    (client.data as any).principal = principal;
  }

  @SubscribeMessage('join')
  async join(@ConnectedSocket() client: Socket, @MessageBody() body: { room: string }) {
    const room = String(body?.room ?? '');
    const principal = (client.data as any).principal as Principal | null;
    const [kind, id] = room.split(':');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: 'bad room' };
    if (kind === 'schedule') {
      await client.join(room);
      return { ok: true };
    }
    if (kind === 'business') {
      if (!principal || principal.kind !== 'user') return { ok: false, error: 'unauthorized' };
      const m = await this.prisma.businessMember.findUnique({ where: { businessId_userId: { businessId: id, userId: principal.userId } } });
      if (!m) return { ok: false, error: 'forbidden' };
      await client.join(room);
      return { ok: true };
    }
    if (kind === 'booking') {
      if (!principal) return { ok: false, error: 'unauthorized' };
      const b = await this.prisma.booking.findUnique({ where: { id }, select: { userId: true, guestPhone: true } });
      if (!b) return { ok: false, error: 'not found' };
      const ok =
        (principal.kind === 'booking' && principal.bookingId === id) ||
        (principal.kind === 'user' && b.userId === principal.userId) ||
        (principal.kind === 'guest' && b.guestPhone === principal.phone);
      if (!ok) return { ok: false, error: 'forbidden' };
      await client.join(room);
      return { ok: true };
    }
    return { ok: false, error: 'unknown room' };
  }

  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket, @MessageBody() body: { room: string }) {
    await client.leave(String(body?.room ?? ''));
    return { ok: true };
  }
}

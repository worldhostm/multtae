import { Inject, Injectable, Logger } from '@nestjs/common';
import { NOTIFICATION_TEMPLATES, renderNotification, type NotificationChannel, type NotificationType, type TemplateVars } from '@multtae/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { OutboxService } from '../outbox/outbox.service';
import { ALIMTALK_SENDER, PUSH_SENDER, SMS_SENDER, type AlimtalkSender, type PushSender, type SmsSender } from './adapters/ports';

export interface NotifyTarget {
  userId?: string | null;
  phone?: string | null;
  businessId?: string | null;
  deeplink?: string;
}

export interface NotifyPayload {
  type: NotificationType;
  target: NotifyTarget;
  vars: TemplateVars;
  /** 발송 직전 재검증용 */
  bookingId?: string;
  dedupeKey: string;
}

/**
 * 9장: 알림은 outbox 작업으로 등록(도메인 트랜잭션 안)하고 워커가 어댑터로 발송한다.
 * API 접수 성공과 실제 전달을 구별하고 notification_logs에 채널별 상태를 남긴다.
 */
@Injectable()
export class NotificationService {
  private readonly log = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(ALIMTALK_SENDER) private readonly alimtalk: AlimtalkSender,
    @Inject(PUSH_SENDER) private readonly push: PushSender,
  ) {
    this.outbox.register('NOTIFY', (p) => this.deliver(p as NotifyPayload));
  }

  /** 도메인 트랜잭션 안에서 호출 */
  async enqueue(tx: Tx, p: NotifyPayload) {
    await this.outbox.enqueue(tx, { type: 'NOTIFY', aggregateId: p.bookingId ?? p.target.businessId ?? 'system', dedupeKey: `notify:${p.dedupeKey}`, payload: p as any });
  }

  /** 워커: 상태 재검증 → 인앱 저장 → 채널별 발송·로그 */
  async deliver(p: NotifyPayload) {
    const tpl = NOTIFICATION_TEMPLATES[p.type];
    if (!tpl) throw new Error(`unknown template ${p.type}`);
    if (tpl.kind === 'PROMOTIONAL') {
      this.log.warn(`promotional notification suppressed in phase 1: ${p.type}`);
      return;
    }
    if (p.bookingId && !(await this.stillRelevant(p))) {
      this.log.log(`skip stale notification ${p.type} for booking ${p.bookingId}`);
      return;
    }
    const rendered = renderNotification(p.type, p.vars);
    const notification = await this.prisma.notification.create({
      data: {
        userId: p.target.userId ?? null,
        phone: p.target.phone ?? null,
        businessId: p.target.businessId ?? null,
        category: rendered.category,
        type: p.type,
        title: rendered.title,
        body: rendered.body,
        deeplink: p.target.deeplink ?? null,
      },
    });
    const channels = this.resolveChannels(tpl.channels, p.target);
    for (const ch of channels) {
      if (ch === 'INAPP') {
        await this.prisma.notificationLog.create({ data: { notificationId: notification.id, channel: 'INAPP', status: 'DELIVERED', sentAt: new Date(), deliveredAt: new Date() } });
        continue;
      }
      const logRow = await this.prisma.notificationLog.create({ data: { notificationId: notification.id, channel: ch, status: 'QUEUED' } });
      try {
        const r = await this.sendVia(ch, p, rendered, tpl.alimtalk);
        await this.prisma.notificationLog.update({
          where: { id: logRow.id },
          data: r.accepted ? { status: 'ACCEPTED', providerMsgId: r.providerMsgId ?? null, sentAt: new Date() } : { status: 'FAILED', error: r.error ?? 'rejected' },
        });
        if (r.accepted && ch === 'ALIMTALK') break; // 알림톡 성공 시 SMS 대체 발송 생략
      } catch (e) {
        await this.prisma.notificationLog.update({ where: { id: logRow.id }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 300) } });
      }
    }
  }

  private resolveChannels(channels: readonly NotificationChannel[], target: NotifyTarget): NotificationChannel[] {
    const out: NotificationChannel[] = [];
    for (const ch of channels) {
      if (ch === 'INAPP' && (target.userId || target.phone || target.businessId)) out.push(ch);
      else if ((ch === 'ALIMTALK' || ch === 'SMS') && target.phone) out.push(ch);
      else if (ch === 'WEBPUSH' && (target.userId || target.businessId)) out.push(ch);
    }
    return out;
  }

  private async sendVia(ch: NotificationChannel, p: NotifyPayload, rendered: { title: string; body: string }, alimtalkTpl?: string) {
    switch (ch) {
      case 'SMS':
        return this.sms.sendSms(p.target.phone!, `[물때예약] ${rendered.body}`);
      case 'ALIMTALK':
        return this.alimtalk.sendAlimtalk(p.target.phone!, p.type, alimtalkTpl ?? rendered.body, Object.fromEntries(Object.entries(p.vars).map(([k, v]) => [k, String(v ?? '')])));
      case 'WEBPUSH': {
        const subs = await this.subscriptionsFor(p.target);
        let accepted = false;
        for (const s of subs) {
          const r = await this.push.sendWebPush({ endpoint: s.endpoint, keys: s.keys as any }, { title: rendered.title, body: rendered.body, url: p.target.deeplink });
          if (r.gone) await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          accepted ||= r.accepted;
        }
        return { accepted: accepted || subs.length === 0, error: subs.length === 0 ? 'no subscription' : undefined };
      }
      default:
        return { accepted: false, error: 'unsupported channel' };
    }
  }

  private async subscriptionsFor(target: NotifyTarget) {
    if (target.userId) return this.prisma.pushSubscription.findMany({ where: { userId: target.userId } });
    if (target.businessId) {
      const members = await this.prisma.businessMember.findMany({ where: { businessId: target.businessId }, select: { userId: true } });
      return this.prisma.pushSubscription.findMany({ where: { userId: { in: members.map((m) => m.userId) } } });
    }
    return [];
  }

  /** 8.2: 발송 직전에 예약 상태·오래된 안내 여부를 재검증 */
  private async stillRelevant(p: NotifyPayload): Promise<boolean> {
    const b = await this.prisma.booking.findUnique({ where: { id: p.bookingId! }, select: { status: true } });
    if (!b) return false;
    switch (p.type) {
      case 'DEPARTURE_CONFIRMED':
        return b.status === 'DEPARTURE_CONFIRMED';
      case 'BOOKING_CONFIRMED':
        return b.status === 'CONFIRMED' || b.status === 'DEPARTURE_CONFIRMED';
      case 'BOOKING_PENDING_APPROVAL':
      case 'OWNER_APPROVAL_REMINDER':
        return b.status === 'PENDING_APPROVAL';
      case 'PAYMENT_LINK':
      case 'OWNER_PAYMENT_LINK_UNPAID':
        return b.status === 'CONFIRMED';
      default:
        return true;
    }
  }

  async listForUser(userId: string, limit = 20) {
    return this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: limit });
  }
  async listForBusiness(businessId: string, limit = 20) {
    return this.prisma.notification.findMany({ where: { businessId }, orderBy: { createdAt: 'desc' }, take: limit });
  }
  /** 6.5 결과 화면: 예약별 발송 상태 */
  async deliveryStatusForBooking(bookingIds: string[], type: NotificationType) {
    const rows = await this.prisma.notification.findMany({
      where: { type, deeplink: { in: bookingIds.map((id) => `/my/${id}`) } },
      include: { logs: true },
    });
    const map = new Map<string, { status: 'DELIVERED' | 'ACCEPTED' | 'FAILED' | 'QUEUED'; channels: { channel: string; status: string }[] }>();
    for (const n of rows) {
      const id = n.deeplink!.split('/').pop()!;
      const statuses = n.logs.map((l) => l.status);
      const status = statuses.includes('DELIVERED') ? 'DELIVERED' : statuses.includes('ACCEPTED') ? 'ACCEPTED' : statuses.includes('QUEUED') ? 'QUEUED' : 'FAILED';
      map.set(id, { status, channels: n.logs.map((l) => ({ channel: l.channel, status: l.status })) });
    }
    return map;
  }
}

export type { Prisma };

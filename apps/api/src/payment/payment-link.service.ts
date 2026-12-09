import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PAYMENT_LINK_HOURS } from '@multtae/shared';
import type { Tx } from '../prisma/prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { DomainError } from '../common/errors/domain.error';

/** 6.7 전화 예약 결제 링크: 256비트 토큰, 해시만 저장, 24시간 또는 판매 마감 중 이른 시각 만료 */
@Injectable()
export class PaymentLinkService {
  constructor(private readonly prisma: PrismaService) {}

  hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  async issue(tx: Tx, bookingId: string, bookingClosesAt: Date, now: Date): Promise<{ token: string; expiresAt: Date }> {
    await tx.paymentLink.updateMany({ where: { bookingId, revokedAt: null, consumedAt: null }, data: { revokedAt: now } });
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Math.min(now.getTime() + PAYMENT_LINK_HOURS * 3_600_000, bookingClosesAt.getTime()));
    await tx.paymentLink.create({ data: { bookingId, tokenHash: this.hash(token), expiresAt } });
    return { token, expiresAt };
  }

  async resolve(token: string) {
    const link = await this.prisma.paymentLink.findUnique({ where: { tokenHash: this.hash(token) }, include: { booking: { include: { schedule: { include: { product: true } }, business: true } } } });
    if (!link || link.revokedAt) throw new DomainError('PAYMENT_LINK_INVALID', '유효하지 않은 결제 링크예요');
    if (link.expiresAt < new Date()) throw new DomainError('PAYMENT_LINK_INVALID', '결제 링크가 만료되었어요. 업체에 다시 요청해 주세요');
    return link;
  }
}

import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { toKstDateString } from '@multtae/shared';
import { Public } from '../auth/auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { DomainError, notFound } from '../common/errors/domain.error';

/** 고객 웹 공개 API. 업체 소개는 60초 공개 캐시, 재고는 no-store (6.2) */
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly prisma: PrismaService, private readonly inventory: InventoryService) {}

  @Get('home')
  @Header('Cache-Control', 'public, max-age=300')
  home() {
    return { phase: 1, message: '업체가 보내준 미니홈 링크로 예약을 시작해 주세요. 지역 탐색·검색은 2단계에서 열립니다.' };
  }

  @Get('businesses/:slug')
  @Header('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=30')
  async business(@Param('slug') slug: string) {
    const b = await this.prisma.business.findFirst({
      where: { slug, status: 'ACTIVE' },
      include: {
        products: { where: { isActive: true }, include: { vessel: { select: { name: true, capacity: true } }, policy: true }, orderBy: { createdAt: 'asc' } },
        policies: { where: { isDefault: true } },
      },
    });
    if (!b) throw notFound('업체');
    return {
      id: b.id, name: b.name, slug: b.slug, types: b.types, description: b.description, phone: b.phone, portName: b.portName, address: b.address,
      lat: b.lat, lng: b.lng, meetingPoint: b.meetingPoint, confirmMode: b.confirmMode, depositMode: b.depositMode, depositRate: b.depositRate,
      products: b.products.map((p) => ({
        id: p.id, name: p.name, description: p.description, images: p.images, species: p.species, departTime: p.departTime, returnTime: p.returnTime,
        defaultCapacity: p.defaultCapacity, pricePerPerson: p.pricePerPerson, includes: p.includes, vessel: p.vessel,
        policy: (p.policy ?? b.policies[0]) ? { name: (p.policy ?? b.policies[0])!.name, rules: (p.policy ?? b.policies[0])!.rules } : null,
      })),
    };
  }

  @Get('businesses/:slug/availability')
  @Header('Cache-Control', 'no-store')
  async availability(@Param('slug') slug: string, @Query('month') month: string) {
    if (!/^\d{4}-\d{2}$/.test(month ?? '')) throw new DomainError('VALIDATION', 'month=YYYY-MM');
    const b = await this.prisma.business.findFirst({ where: { slug, status: 'ACTIVE' }, select: { id: true } });
    if (!b) throw notFound('업체');
    const from = new Date(`${month}-01T00:00:00Z`);
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    const schedules = await this.prisma.fishingSchedule.findMany({
      where: { businessId: b.id, date: { gte: from, lt: to }, product: { isActive: true } },
      select: { id: true, productId: true, date: true, departAt: true, returnAt: true, bookingClosesAt: true, capacity: true, pricePerPerson: true, status: true, version: true },
      orderBy: [{ date: 'asc' }, { departAt: 'asc' }],
    });
    const reserved = await this.inventory.remainingForSchedules(schedules.map((s) => s.id));
    const now = Date.now();
    return {
      month,
      schedules: schedules.map((s) => {
        const r = Math.max(0, s.capacity - (reserved.get(s.id) ?? 0));
        const closedByTime = s.bookingClosesAt.getTime() <= now;
        return { ...s, date: toKstDateString(s.date), remaining: r, sellable: s.status === 'OPEN' && !closedByTime && r > 0, display: displayState(s.status, r, s.capacity, closedByTime) };
      }),
    };
  }

  @Get('schedules/:id')
  @Header('Cache-Control', 'no-store')
  async schedule(@Param('id') id: string) {
    const s = await this.prisma.fishingSchedule.findUnique({ where: { id }, include: { product: { include: { vessel: true, policy: true, business: { select: { id: true, name: true, slug: true, status: true, confirmMode: true, depositMode: true, depositRate: true, meetingPoint: true, policies: { where: { isDefault: true } } } } } } } });
    if (!s || s.product.business.status !== 'ACTIVE') throw notFound('일정');
    const reserved = (await this.inventory.remainingForSchedules([s.id])).get(s.id) ?? 0;
    const remaining = Math.max(0, s.capacity - reserved);
    const closedByTime = s.bookingClosesAt.getTime() <= Date.now();
    const policy = s.product.policy ?? s.product.business.policies[0] ?? null;
    return {
      id: s.id, date: toKstDateString(s.date), departAt: s.departAt, returnAt: s.returnAt, bookingClosesAt: s.bookingClosesAt, capacity: s.capacity, remaining,
      pricePerPerson: s.pricePerPerson, status: s.status, version: s.version, sellable: s.status === 'OPEN' && !closedByTime && remaining > 0,
      display: displayState(s.status, remaining, s.capacity, closedByTime),
      product: { id: s.product.id, name: s.product.name, species: s.product.species, includes: s.product.includes, images: s.product.images, vessel: { name: s.product.vessel.name } },
      business: { id: s.product.business.id, name: s.product.business.name, slug: s.product.business.slug, confirmMode: s.product.business.confirmMode, depositMode: s.product.business.depositMode, depositRate: s.product.business.depositRate, meetingPoint: s.product.business.meetingPoint },
      policy: policy ? { name: policy.name, rules: policy.rules } : null,
    };
  }
}

/** 14.3 잔여석 상태 5종: available · few-left · closing · closed · suspended · weather-cancel */
export function displayState(status: string, remaining: number, capacity: number, closedByTime: boolean) {
  if (status === 'CANCELLED_WEATHER') return 'weather-cancel';
  if (status === 'CANCELLED_BUSINESS') return 'closed';
  if (status === 'SUSPENDED') return 'suspended';
  if (status === 'DEPARTURE_CONFIRMED') return 'departure-ok';
  if (status === 'DONE' || status === 'CLOSED' || closedByTime || remaining === 0) return 'closed';
  if (remaining <= Math.max(2, Math.ceil(capacity * 0.2))) return 'few-left';
  return 'available';
}

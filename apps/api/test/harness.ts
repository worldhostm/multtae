import { execSync } from 'node:child_process';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { json } from 'express';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/token.service';
import { requestIdMiddleware } from '../src/common/http/request-id.middleware';
import type { Principal, MemberContext } from '../src/auth/principal';

export interface Harness {
  app: INestApplication;
  prisma: PrismaService;
  tokens: TokenService;
  container: StartedPostgreSqlContainer;
  stop(): Promise<void>;
}

/** 실제 PostgreSQL 16 컨테이너 + Nest 앱 (크론 비활성, 가짜 PG, console 발송) */
export async function startHarness(): Promise<Harness> {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const url = container.getConnectionUri();
  Object.assign(process.env, {
    APP_ENV: 'test', TZ: 'UTC', DATABASE_URL: url, DIRECT_DATABASE_URL: url, JOBS_ENABLED: 'false', PAYMENT_PROVIDER: 'fake', SMS_PROVIDER: 'console', ALIMTALK_PROVIDER: 'console',
    JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-xx', JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret', OTP_HMAC_SECRET: 'test-otp-hmac-secret-test-otp-hmac-secret',
    WEB_ORIGIN: 'http://web.test', OWNER_ORIGIN: 'http://owner.test', PORT: '0',
  });
  execSync('pnpm exec prisma migrate deploy', { cwd: `${__dirname}/..`, env: { ...process.env }, stdio: 'pipe' });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false, logger: ['error'] });
  app.use(requestIdMiddleware);
  app.use(json({ limit: '1mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.setGlobalPrefix('api/v1');
  await app.init();
  const prisma = app.get(PrismaService);
  const tokens = app.get(TokenService);
  return { app, prisma, tokens, container, stop: async () => { await app.close(); await container.stop(); } };
}

export interface Fixture {
  businessId: string;
  ownerId: string;
  staffId: string;
  productId: string;
  scheduleId: string;
  policyId: string;
  owner: MemberContext;
  staff: MemberContext;
  ownerPrincipal: Principal;
}

export async function seedFixture(h: Harness, opts: { capacity?: number; confirmMode?: 'INSTANT' | 'APPROVAL'; depositMode?: 'DEPOSIT_RATE' | 'FULL'; depositRate?: number; departInHours?: number; slug?: string } = {}): Promise<Fixture> {
  const slug = opts.slug ?? `biz-${Math.random().toString(36).slice(2, 8)}`;
  const owner = await h.prisma.user.create({ data: { phone: `+8210${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`, name: '사장', phoneVerifiedAt: new Date() } });
  const staff = await h.prisma.user.create({ data: { phone: `+8210${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`, name: '직원', phoneVerifiedAt: new Date() } });
  const b = await h.prisma.business.create({
    data: { name: `테스트 ${slug}`, slug, types: ['FISHING_BOAT'], status: 'ACTIVE', phone: owner.phone, confirmMode: opts.confirmMode ?? 'INSTANT', depositMode: opts.depositMode ?? 'DEPOSIT_RATE', depositRate: opts.depositRate ?? 30, approvalTimeoutMin: 180,
      members: { create: [{ userId: owner.id, role: 'OWNER' }, { userId: staff.id, role: 'STAFF' }] } },
  });
  const policy = await h.prisma.cancellationPolicy.create({ data: { businessId: b.id, name: '기본', isDefault: true, rules: [{ days_before: 7, refund_pct: 100 }, { days_before: 3, refund_pct: 70 }, { days_before: 1, refund_pct: 30 }, { days_before: 0, refund_pct: 0 }] } });
  await h.prisma.business.update({ where: { id: b.id }, data: { defaultPolicyId: policy.id } });
  const vessel = await h.prisma.vessel.create({ data: { businessId: b.id, name: '1호', capacity: 20 } });
  const product = await h.prisma.product.create({ data: { businessId: b.id, name: '오전 출조', vesselId: vessel.id, species: ['우럭'], departTime: '05:00', returnTime: '12:00', defaultCapacity: opts.capacity ?? 10, pricePerPerson: 50_000 } });
  const departAt = new Date(Date.now() + (opts.departInHours ?? 24 * 5) * 3_600_000);
  const schedule = await h.prisma.fishingSchedule.create({
    data: { productId: product.id, businessId: b.id, date: new Date(departAt.toISOString().slice(0, 10)), departAt, returnAt: new Date(departAt.getTime() + 7 * 3_600_000), bookingClosesAt: new Date(departAt.getTime() - 3_600_000), capacity: opts.capacity ?? 10, pricePerPerson: 50_000 },
  });
  return {
    businessId: b.id, ownerId: owner.id, staffId: staff.id, productId: product.id, scheduleId: schedule.id, policyId: policy.id,
    owner: { businessId: b.id, userId: owner.id, role: 'OWNER' }, staff: { businessId: b.id, userId: staff.id, role: 'STAFF' },
    ownerPrincipal: { kind: 'user', userId: owner.id, role: 'USER', phone: owner.phone },
  };
}

export function guest(i: number): Principal {
  return { kind: 'guest', phone: `+82109${String(i).padStart(7, '0')}`, sessionId: `s${i}` };
}

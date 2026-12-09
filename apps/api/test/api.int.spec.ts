import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { startHarness, seedFixture, type Harness } from './harness';

let h: Harness;
let http: ReturnType<typeof request>;
const API = '/api/v1';

beforeAll(async () => {
  h = await startHarness();
  http = request(h.app.getHttpServer());
});
afterAll(() => h.stop());

async function otp(phone: string, purpose: string, extra: Record<string, unknown> = {}, status = 200) {
  const r1 = await http.post(`${API}/auth/phone/request`).send({ phone, purpose }).expect(201);
  return http.post(`${API}/auth/phone/verify`).send({ challengeId: r1.body.challengeId, code: '000000', ...extra }).expect(status);
}

describe('인증·권한·API 계약 (12장 권한·API)', () => {
  it('OTP: 틀린 코드 5회 → 잠금 429, 소비된 챌린지 재사용 거절', async () => {
    const r1 = await http.post(`${API}/auth/phone/request`).send({ phone: '010-5555-0001', purpose: 'SIGNUP' }).expect(201);
    expect(r1.body.challengeId).toBeDefined();
    for (let i = 0; i < 4; i++) await http.post(`${API}/auth/phone/verify`).send({ challengeId: r1.body.challengeId, code: '111111' }).expect(400);
    const locked = await http.post(`${API}/auth/phone/verify`).send({ challengeId: r1.body.challengeId, code: '111111' }).expect(429);
    expect(locked.body.code).toBe('PHONE_VERIFY_LOCKED');
    await http.post(`${API}/auth/phone/verify`).send({ challengeId: r1.body.challengeId, code: '000000' }).expect(429);
    // 재요청 간격 60초 → 429
    const again = await http.post(`${API}/auth/phone/request`).send({ phone: '010-5555-0001', purpose: 'SIGNUP' }).expect(429);
    expect(again.body.code).toBe('OTP_RATE_LIMITED');
  });

  it('회원 로그인 → refresh 회전 → 이전 refresh 재사용 시 family 폐기', async () => {
    const v = await otp('010-5555-0002', 'SIGNUP', { name: '회원' });
    expect(v.body.kind).toBe('user');
    const cookie = v.headers['set-cookie']?.[0] as string;
    expect(cookie).toMatch(/mt_refresh=/);
    expect(cookie).toMatch(/HttpOnly/);
    const r1 = await http.post(`${API}/auth/refresh`).set('Cookie', cookie).set('Origin', 'http://web.test');
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    const cookie2 = r1.headers['set-cookie']?.[0] as string;
    await http.post(`${API}/auth/refresh`).set('Cookie', cookie).set('Origin', 'http://web.test').expect(403); // 재사용 탐지
    await http.post(`${API}/auth/refresh`).set('Cookie', cookie2).set('Origin', 'http://web.test').expect(403); // family 전체 폐기
    await http.post(`${API}/auth/refresh`).set('Cookie', cookie2).set('Origin', 'http://evil.test').expect(403);
    await http.get(`${API}/me`).set('Authorization', `Bearer ${v.body.accessToken}`).expect(200);
  });

  it('게스트: 전화번호만으로 목록 불가, 예약번호 재인증으로 자기 예약만, 타 게스트 예약 403', async () => {
    const f = await seedFixture(h);
    const g1 = await otp('010-5555-0003', 'GUEST_BOOKING');
    const hold = await http.post(`${API}/bookings/hold`).set('Authorization', `Bearer ${g1.body.guestToken}`).set('Idempotency-Key', 'h1').send({ scheduleId: f.scheduleId, partySize: 2 }).expect(201);
    expect(hold.body.status).toBe('HELD');
    expect(hold.body.bookingToken).toBeDefined();
    expect(hold.headers['cache-control']).toMatch(/no-store/);
    // 같은 키 재생 → 같은 예약
    const replay = await http.post(`${API}/bookings/hold`).set('Authorization', `Bearer ${g1.body.guestToken}`).set('Idempotency-Key', 'h1').send({ scheduleId: f.scheduleId, partySize: 2 }).expect(201);
    expect(replay.body.id).toBe(hold.body.id);
    // 같은 키 다른 본문 → 409
    await http.post(`${API}/bookings/hold`).set('Authorization', `Bearer ${g1.body.guestToken}`).set('Idempotency-Key', 'h1').send({ scheduleId: f.scheduleId, partySize: 3 }).expect(409);
    // 키 없음 → 400
    await http.post(`${API}/bookings/hold`).set('Authorization', `Bearer ${g1.body.guestToken}`).send({ scheduleId: f.scheduleId, partySize: 1 }).expect(400);
    // 게스트 목록 조회 금지
    await http.get(`${API}/bookings`).set('Authorization', `Bearer ${g1.body.guestToken}`).expect(403);
    // 다른 게스트 → 403
    const g2 = await otp('010-5555-0004', 'GUEST_BOOKING');
    await http.get(`${API}/bookings/${hold.body.id}`).set('Authorization', `Bearer ${g2.body.guestToken}`).expect(403);
    // LOOKUP: 예약번호 없으면 400, 번호 불일치 404, 일치 시 booking 토큰
    const l1 = await http.post(`${API}/auth/phone/request`).send({ phone: '010-5555-0003', purpose: 'LOOKUP' });
    expect([201, 429]).toContain(l1.status);
    await h.prisma.otpRateLimit.deleteMany({});
    const lr = await http.post(`${API}/auth/phone/request`).send({ phone: '010-5555-0003', purpose: 'LOOKUP' }).expect(201);
    await http.post(`${API}/auth/phone/verify`).send({ challengeId: lr.body.challengeId, code: '000000' }).expect(400);
    await h.prisma.otpRateLimit.deleteMany({});
    const lr2 = await http.post(`${API}/auth/phone/request`).send({ phone: '010-5555-0003', purpose: 'LOOKUP' }).expect(201);
    const lv = await http.post(`${API}/auth/phone/verify`).send({ challengeId: lr2.body.challengeId, code: '000000', bookingNo: hold.body.bookingNo }).expect(200);
    expect(lv.body.kind).toBe('booking');
    const mine = await http.get(`${API}/bookings/${hold.body.id}`).set('Authorization', `Bearer ${lv.body.bookingToken}`).expect(200);
    expect(mine.body.bookingNo).toBe(hold.body.bookingNo);
    await http.get(`${API}/bookings/hold`).set('Authorization', `Bearer ${lv.body.bookingToken}`).expect(400);
  });

  it('업체 권한: 타 업체 헤더 403, STAFF는 설정·직원 변경 불가, OWNER는 가능', async () => {
    const f = await seedFixture(h);
    const f2 = await seedFixture(h);
    const ownerTok = h.tokens.signAccess({ id: f.ownerId, platformRole: 'USER', phone: '+821000000001' });
    const staffTok = h.tokens.signAccess({ id: f.staffId, platformRole: 'USER', phone: '+821000000002' });
    await http.get(`${API}/owner/today`).set('Authorization', `Bearer ${ownerTok}`).set('X-Business-Id', f.businessId).expect(200);
    await http.get(`${API}/owner/today`).set('Authorization', `Bearer ${ownerTok}`).set('X-Business-Id', f2.businessId).expect(403);
    await http.get(`${API}/owner/today`).set('Authorization', `Bearer ${ownerTok}`).expect(400);
    await http.get(`${API}/owner/today`).expect(401);
    await http.get(`${API}/owner/settings`).set('Authorization', `Bearer ${staffTok}`).set('X-Business-Id', f.businessId).expect(200);
    await http.patch(`${API}/owner/settings`).set('Authorization', `Bearer ${staffTok}`).set('X-Business-Id', f.businessId).send({ confirmMode: 'APPROVAL' }).expect(403);
    await http.post(`${API}/owner/members`).set('Authorization', `Bearer ${staffTok}`).set('X-Business-Id', f.businessId).send({ phone: '010-1234-9999', role: 'STAFF' }).expect(403);
    await http.patch(`${API}/owner/settings`).set('Authorization', `Bearer ${ownerTok}`).set('X-Business-Id', f.businessId).send({ confirmMode: 'APPROVAL' }).expect(200);
    const q = await http.post(`${API}/owner/bookings/quick`).set('Authorization', `Bearer ${staffTok}`).set('X-Business-Id', f.businessId).set('Idempotency-Key', 'q1').send({ scheduleId: f.scheduleId, guestName: '김', guestPhone: '010-7777-1111', partySize: 2, paymentMethod: 'ONSITE' }).expect(201);
    expect(q.body.status).toBe('CONFIRMED');
    // 타 업체의 일정으로 전화 예약 → 404
    await http.post(`${API}/owner/bookings/quick`).set('Authorization', `Bearer ${staffTok}`).set('X-Business-Id', f.businessId).set('Idempotency-Key', 'q2').send({ scheduleId: f2.scheduleId, guestName: '김', guestPhone: '010-7777-1111', partySize: 2, paymentMethod: 'ONSITE' }).expect(404);
    // 운영자 API는 ADMIN만
    await http.get(`${API}/admin/businesses`).set('Authorization', `Bearer ${ownerTok}`).expect(403);
  });

  it('공개 API: 업체 상세 60초 공개 캐시, 재고는 no-store, 미승인 업체 404', async () => {
    const f = await seedFixture(h);
    const b = await h.prisma.business.findUniqueOrThrow({ where: { id: f.businessId } });
    const r = await http.get(`${API}/public/businesses/${b.slug}`).expect(200);
    expect(r.headers['cache-control']).toMatch(/public, max-age=60/);
    expect(r.body.products[0].policy.rules).toHaveLength(4);
    const month = (await h.prisma.fishingSchedule.findUniqueOrThrow({ where: { id: f.scheduleId } })).date.toISOString().slice(0, 7);
    const av = await http.get(`${API}/public/businesses/${b.slug}/availability?month=${month}`).expect(200);
    expect(av.headers['cache-control']).toBe('no-store');
    expect(av.body.schedules[0]).toMatchObject({ remaining: 10, sellable: true, display: 'available' });
    await h.prisma.business.update({ where: { id: f.businessId }, data: { status: 'UNDER_REVIEW' } });
    await http.get(`${API}/public/businesses/${b.slug}`).expect(404);
    const err = await http.get(`${API}/public/schedules/00000000-0000-4000-8000-000000000000`).expect(404);
    expect(err.body).toMatchObject({ code: 'NOT_FOUND' });
    expect(err.body.requestId).toBeDefined();
  });

  it('웹훅: raw body 보존, 2xx 후 inbox 저장', async () => {
    const raw = JSON.stringify({ eventType: 'PAYMENT_STATUS_CHANGED', createdAt: '2026-12-09T00:00:00.000000', data: { orderId: 'no-such-order', status: 'DONE' } });
    await http.post(`${API}/webhooks/toss`).set('Content-Type', 'application/json').send(raw).expect(200);
    const row = await h.prisma.webhookInbox.findFirst({ where: { provider: 'FAKE' } });
    expect(row?.status).toBe('IGNORED');
  });
});

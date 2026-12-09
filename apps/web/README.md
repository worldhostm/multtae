# 고객 웹 (`apps/web`)

Next.js 15 App Router. 업체 미니홈(SSR, OG 메타)과 예약·결제·조회 플로우(클라이언트).

| 경로 | 설명 |
|---|---|
| `/` | 1단계 홈(안내 + 내 예약/로그인) |
| `/s/[slug]` | 업체 미니홈 — 60초 revalidate, 카카오톡 미리보기용 OG |
| `/s/[slug]/book` | 월별 일정·잔여석(no-store, 30초 폴링 + `schedule:<id>` 소켓) → 인원 선택 → 게스트 OTP → `POST /bookings/hold` (SEAT_CONFLICT 다이얼로그) |
| `/book/[id]/details` | 10분 카운트다운(서버 시각 보정), 예약자·탑승자 입력 → `PATCH /bookings/:id/details` |
| `/book/[id]/pay` | `prepare → confirm` 2단계 결제. fake PG는 승인/거절/응답유실 버튼, toss는 SDK v2 리다이렉트. 202(PROCESSING)면 3초 폴링 |
| `/book/[id]/done` | 확정/승인 대기 안내, `booking:<id>` 소켓으로 상태 갱신 |
| `/my` | 회원: 내 예약 목록(커서 페이지네이션). 비회원: 예약번호 조회로 안내 |
| `/my/lookup` | 예약번호 + 휴대폰 OTP(LOOKUP) → 예약 한정 토큰 |
| `/my/[id]` | 예약 상세, 환불 미리보기 → 2차 확인 → `POST /bookings/:id/cancel`(quoteId·expectedRefundAmount) |
| `/pay/[token]` | 전화 예약 결제 링크(공개, 토큰만) |
| `/login` | 휴대폰 OTP(SIGNUP) 로그인 |

## 토큰 (기획서 11.1)
- 회원 access 토큰: 메모리만. 새로고침 시 `mt_refresh` 쿠키로 `/auth/refresh`
- 게스트 세션(10분)·예약 한정 토큰(15분): PG 리다이렉트·새로고침을 넘기기 위해 `sessionStorage`
- 비회원 요청은 `authFor(bookingId)`로 토큰을 고른다: 회원 > 예약 한정 > 게스트

## 실행
```bash
cp .env.local.example .env.local   # NEXT_PUBLIC_API_URL
pnpm --filter @multtae/web dev     # http://localhost:3000
```

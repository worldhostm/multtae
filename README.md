# multtae (물때예약)

낚시·민박 예약 앱 1단계 구현. 설계 기준은 [`docs/낚시·민박 예약 앱 개발 기획서.md`](docs/) 와 `docs/adr/`.

## 구성

| 경로 | 내용 |
| --- | --- |
| `apps/api` | NestJS 11 + Prisma 6 + PostgreSQL 16. REST `/api/v1`, Socket.IO, 크론, 운영 CLI |
| `apps/web` | Next.js 15 고객 웹·업체 미니홈 (`/s/:slug`) |
| `apps/owner` | Vite React PWA 사장님 앱(≤767px) · 관리 웹(≥1280px) |
| `packages/shared` | 예약 상태 전이표, 환불 계산, zod 스키마, 알림 템플릿 |
| `packages/api-client` | 프론트 공용 fetch 래퍼·훅 |
| `packages/ui` | 디자인 토큰·공통 컴포넌트 |

## 시작

```bash
nvm use                 # Node 22.21.1
corepack enable && pnpm install --frozen-lockfile
cp .env.example .env
pnpm db:up              # Docker PostgreSQL 16 (호스트 포트 5434)
pnpm db:migrate && pnpm db:seed
pnpm dev                # api :4000, web :3000, owner :5173
```

로컬 OTP는 `000000`, 결제는 `PAYMENT_PROVIDER=fake`(즉시 승인)입니다. production에서 이 설정이 남아 있으면 API가 시작되지 않습니다.

## 검증

```bash
pnpm turbo lint typecheck test   # 단위
pnpm turbo test:integration      # Testcontainers PostgreSQL (Docker 필요)
```

# ADR-0001 S0 런타임·프레임워크 버전 고정

- 날짜: 2026-12-09 · 상태: 확정 · 결정자: 개발 책임자

## 배경

기획서 2장은 "원문의 버전 번호를 무조건 최신 권장으로 해석하지 않는다"고 하며, S0에서 호환 조합을 빌드로 검증하고 ADR에 남기도록 요구한다. 2026-12-09 기준 npm `latest`는 TypeScript 7, NestJS 12, Prisma 8 RC, Next.js 16.5, Vite 8이다.

## 결정

| 영역 | 버전 | 근거 |
| --- | --- | --- |
| Node.js | 22.21.1 (`.nvmrc`) | 설치된 LTS. 2027-04까지 유지보수 |
| pnpm | 10.20.0 (`packageManager`) | frozen lockfile로 CI 재현 |
| TypeScript | 5.9.3 | 7.x(네이티브 포트)는 NestJS가 요구하는 `emitDecoratorMetadata` 지원이 확인되지 않음 |
| NestJS | 11.2.12 (`legacy` 태그) | 기획서 1장이 NestJS 11을 명시. @nestjs/config 4.0.x, @nestjs/jwt 11.0.x, @nestjs/schedule 6.1.x, @nestjs/swagger 11.4.x, @nestjs/throttler 6.x |
| Prisma | 6.19.3 (`prev` 태그) | 7.x는 `prisma.config.ts`·드라이버 어댑터 필수 등 설정 체계가 달라 S0 범위에서 검증하지 않음. 6.x는 PostgreSQL 16·`$queryRaw` 행 잠금 요구를 충족 |
| Next.js | 15.5.29 (`backport` 태그) | App Router. 16.x는 Turbopack 기본·`proxy.ts` 등 변경이 커 2단계 업그레이드 과제로 둔다 |
| React | 19.2.x | Next 15.5·Vite 7 양쪽 호환 |
| Vite / vite-plugin-pwa | 7.3.8 / 1.3.0 | 8.x·2.x는 출시 직후라 제외 |
| vitest | 3.2.7 (`V3` 태그) | Vite 7 호환 |
| zod / nestjs-zod | 4.x / 5.6.0 | 프론트·백 공유 스키마 |
| Tailwind CSS | 4.x | `@tailwindcss/vite`·`@tailwindcss/postcss` |
| Socket.IO | 4.8.x | 단일 인스턴스, Redis 어댑터 없음 |
| Testcontainers | @testcontainers/postgresql 12.x | 재고 동시성 테스트는 실제 PostgreSQL 16 |

## 영향

- 메이저 업그레이드(NestJS 12, Prisma 7+, Next 16, TS 7)는 각각 별도 ADR·브랜치에서 빌드·테스트 통과 후 반영한다.
- Railway Dockerfile은 `node:22.21.1-alpine` 이미지를 고정한다.

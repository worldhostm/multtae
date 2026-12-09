# @multtae/owner - 사장님 앱 + 관리 웹

Vite + React 19 + TypeScript + PWA로 구현된 낚시/민박 예약 관리 앱입니다.

## 개발 환경 설정

### 필수 조건
- Node.js 22.21.1 (`.nvmrc` 참고)
- pnpm 10.20.0

### 설치 및 실행

```bash
# 루트에서 의존성 설치
pnpm install

# 개발 서버 실행 (포트 3001)
pnpm --filter @multtae/owner dev

# 프로덕션 빌드
pnpm --filter @multtae/owner build

# 빌드 결과 미리보기
pnpm --filter @multtae/owner preview

# 린트 & 타입 체크
pnpm --filter @multtae/owner lint
pnpm --filter @multtae/owner typecheck
```

## 프로젝트 구조

```
apps/owner/
├── src/
│   ├── components/        # 공유 컴포넌트 (Shell, ProtectedRoute)
│   ├── contexts/          # 인증 컨텍스트
│   ├── pages/             # 페이지 컴포넌트
│   │   ├── auth/          # 로그인, 업체 선택
│   │   ├── onboarding/    # 입점 신청 (B-01)
│   │   ├── today/         # 오늘 (B-03)
│   │   ├── bookings/      # 예약 (B-04)
│   │   ├── calendar/      # 달력 (B-05)
│   │   ├── quick-booking/ # 전화 예약 (B-06)
│   │   ├── departure/     # 출항 결정 (B-07)
│   │   ├── manifest/      # 승선 명부 (B-08)
│   │   ├── products/      # 상품 (B-02)
│   │   ├── customers/     # 고객 (B-09)
│   │   └── settings/      # 설정 (B-12)
│   ├── App.tsx            # 루트 앱 컴포넌트
│   ├── router.tsx         # React Router 설정
│   ├── main.tsx           # 엔트리 포인트
│   └── index.css          # 전역 스타일
├── public/                # 정적 자산
├── index.html             # HTML 템플릿
├── vite.config.ts         # Vite + PWA 설정
├── tailwind.config.ts     # Tailwind CSS 설정
└── tsconfig.json          # TypeScript 설정
```

## 주요 기능

### 1단계 필수 기능

- **인증**: 휴대폰 OTP 인증 (`/login`)
- **업체 선택**: 여러 업체 관리 (`/select-business`)
- **입점 신청**: 단계형 마법사 (`/onboarding`)
- **오늘**: 할 일 카드 + 출조 카드 (`/today`)
- **예약**: 목록 조회 및 상태 관리 (`/bookings`)
- **달력**: 월 단위 일정 보기 (`/calendar`)
- **상품**: CRUD 및 반복 일정 (`/products`)
- **전화 예약**: 빠른 기록 (`/quick-booking`)
- **출항 결정**: 일괄 처리 (`/departure/:scheduleId`)
- **승선 명부**: 체크인 (`/manifest/:scheduleId`)
- **고객**: 통합 조회 (`/customers`)
- **설정**: 최소 필수 설정 (`/settings`)

### 반응형 UI

- **모바일** (≤767px, 태블릿 768-1279px): 하단 5개 탭 네비게이션
- **데스크톱** (≥1280px): 좌측 메뉴 + 메인 콘텐츠

### PWA 지원

- 매니페스트 & 서비스워커 자동 생성
- 오프라인 모드 (선택)
- 홈화면 설치
- Web Push 준비

## 환경 변수

`.env.local` 파일 생성:

```env
VITE_API_URL=http://localhost:3000/api/v1
VITE_VAPID_PUBLIC_KEY=<WebPush 공개 키>
```

## 2단계 범위 (미구현)

- 고객 앱 (Expo)
- 오프라인 명부 동기화
- PDF 명부 다운로드
- 조황 게시
- 정산 상세
- 소셜 로그인
- 엑셀 이관

## API 계약

기획서 7.1 기준. 엔드포인트 형태:

- 인증: `POST /auth/phone/request`, `POST /auth/phone/verify`
- 예약: `GET /bookings`, `POST /bookings/hold`, `POST /bookings/:id/cancel`
- 사장님: `GET /owner/today`, `GET /owner/bookings`, `POST /owner/schedules/:id/decision`
- 파일: `POST /files/presign`

현재는 목(mock) 구현 상태이며, API 연동 예정.

## 기술 스택

- **React 19.2.3** - UI
- **Vite 7.3.8** - 번들러
- **React Router 7.18.7** - 라우팅
- **TanStack Query 5** - 데이터 페칭
- **React Hook Form** - 폼 관리
- **Tailwind CSS 4** - 스타일
- **TypeScript 5.9.3** - 타입 안정성
- **Socket.IO 4.8** - 실시간 통신 (준비)
- **Zod 4.6.7** - 스키마 검증

## 빌드 & 배포

### 로컬 빌드

```bash
pnpm build
```

`dist/` 디렉토리에 최적화된 정적 자산 생성. 매니페스트와 서비스워커 포함.

### Vercel 배포

Vercel에 연동 시 다음 설정:

- **Framework Preset**: Vite
- **Build Command**: `pnpm turbo build --filter=@multtae/owner`
- **Install Command**: `pnpm install`
- **Output Directory**: `dist`

## 디버깅

개발 중 Vite 프록시로 API 호출:

```
http://localhost:3001/api/v1/* → http://localhost:3000/api/v1/*
```

## 체크리스트

- [ ] 모든 페이지 라우트 동작 확인
- [ ] 모바일 반응형 (360px, 768px, 1280px) 테스트
- [ ] PWA 매니페스트 & SW 생성 확인
- [ ] 프로덕션 빌드 성공
- [ ] TypeScript 타입 체크 통과
- [ ] ESLint 린트 통과

## 참고

- 기획서: `/docs/낚시·민박 예약 앱 개발 기획서.md`
- ADR: `/docs/adr/`
- UI 컴포넌트: `packages/ui/`
- 공유 타입/스키마: `packages/shared/`

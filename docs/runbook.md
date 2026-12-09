# 운영 런북 (1단계)

기획서 16장 기준. 모든 운영 명령은 서비스 함수를 호출하고 `audit_logs`에 기록된다. raw SQL로 상태를 고치지 않는다.

## 로컬 실행

```bash
pnpm db:up && pnpm db:migrate && pnpm db:seed
pnpm --filter @multtae/api dev        # :4000, Swagger /api/docs
pnpm --filter @multtae/web dev        # :3000
pnpm --filter @multtae/owner dev      # :5173
```

시드 계정: 운영자 `+821000000000`, 사장님 `+821011110010 / 20 / 30`, 직원 `+821011110099`. 로컬 OTP `000000`. 결제는 `PAYMENT_PROVIDER=fake`로 즉시 승인되며 `paymentKey` 접두사로 장애를 주입한다(`fake_reject_`, `fake_timeout_`, `fake_timeout_fail_`, `fake_cancel_timeout_`).

## 운영 CLI (`pnpm --filter @multtae/api cli …`)

| 명령 | 용도 |
| --- | --- |
| `business list [--status UNDER_REVIEW]` | 입점 심사 대기 목록 |
| `business approve <id>` / `business reject <id> --reason "…"` | 심사 승인·반려 (`BUSINESS_APPROVE` 감사 로그) |
| `payments reconcile --dry-run` | 진행 중/UNKNOWN 승인·환불, 취소 예약의 미등록 환불 목록. `--dry-run` 없이 실행하면 PG 조회로 수렴 |
| `jobs list-failed` | outbox DEAD 작업 |
| `jobs retry --event-id <eventId>` | DEAD → PENDING 재처리 (중복 위험 검토 후) |
| `jobs run expireHolds\|outbox\|scheduled\|complete` | 크론을 수동 1회 실행 |

## 경보 기준(제안값, 16.1)

- `/health/ready` 실패, 5분 5xx 1% 초과
- `payment_attempts.status IN (PROCESSING, UNKNOWN)` 1분 초과 경고 / 10분 초과 긴급 (로그 `payment attempt … UNKNOWN`)
- outbox 가장 오래된 미처리 2분 초과, DEAD 1건 이상 (`jobs list-failed`)
- 환불 `FAILED` 발생 → PG 콘솔 확인 후 같은 operation 재처리. 임의 DONE 변경 금지

## 결제 장애 대응

1. 고객이 "결제 확인 중"에 머묾 → `payments reconcile --dry-run`으로 시도 조회 → PG 콘솔 승인 여부 확인 → `payments reconcile` 실행.
2. 기상 취소 뒤 환불 미완료 → 사장님 앱 B-07 결과 화면 또는 `decision-result` API에서 `refund.status`를 확인. `FAILED`면 PG 취소 가능 금액을 확인하고 `jobs retry`.
3. 재시작·배포 중 종료된 작업은 lease 만료(60초) 후 다른 작업자가 회수한다.

## 배포 (10.4)

1. PR → CI(lint·typecheck·단위·`prisma migrate diff`·통합·빌드).
2. `main` 머지 → Railway Dockerfile 빌드, pre-deploy `pnpm --filter @multtae/api prisma:migrate`, `/health/ready` 통과 후 교체.
3. production 환경 변수 점검: `PAYMENT_PROVIDER=toss`, `SMS_PROVIDER`/`ALIMTALK_PROVIDER` 실제 대행사, `OTP_FIXED_CODE` 미설정. 하나라도 개발값이면 서버가 기동을 거부한다.
4. 롤백은 이전 이미지 재배포. DB는 확장-수축 패턴으로 역호환 유지.

## 아직 켜지 않는 것 (15장 미결)

- `PAYMENTS_LIVE_ENABLED=true` — PG 가맹점·수납·지급 계약과 환불 권한 확인 전 금지
- 알림톡·SMS 실발송 — 대행사 계약·템플릿 검수 후 `SolapiSmsAdapter` 구현
- 승선 명부 보존·파기 자동화 — 보존 정책표 승인 후 `MANIFEST_RETENTION_POLICY_VERSION` 설정
- 오프라인 명부 캐시 — `OFFLINE_MANIFEST_ENABLED` 기본 false

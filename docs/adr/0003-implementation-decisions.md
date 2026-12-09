# ADR-0003 1단계 구현 중 결정 사항

- 날짜: 2026-12-09 · 상태: 확정 · 결정자: 개발 책임자

| 결정 | 선택 | 근거·영향 |
| --- | --- | --- |
| 로컬 PostgreSQL 포트 | 호스트 5434 | 개발 머신의 기존 5432/5433 컨테이너와 충돌. `.env.example`·`docker-compose.yml` 반영 |
| Testcontainers | `@testcontainers/postgresql` 11.14.0 | 12.x는 Node ≥22.22 요구. Node 22.21.1 LTS 유지 |
| 가짜 PG 장애 주입 | `paymentKey` 접두사 | 12장 결제 장애 시나리오를 CI에서 결정론적으로 재현 (`fake_reject_`, `fake_timeout_`, `fake_timeout_fail_`, `fake_cancel_timeout_`) |
| 멱등 키 범위 | `user:<id>` / `guest:<phone>` / `booking:<id>` / `business:<id>:user:<id>` + 경로 | 7.3. 진행 중 15초 초과 레코드는 프로세스 사망으로 보고 재시도 허용 |
| 승인 대기 마감 | `min(승인 진입 + approval_timeout_min, 출항 − 60분)` | 6.6의 "출항 전 승인 마감"을 60분으로 고정(설정화는 2단계) |
| 뒤늦은 승인 | 보상 환불을 `cancel_reason`과 같은 사유로 등록 | 6.9-5. 예약은 되살리지 않음 |
| 환불 기준 | `refundableBalance = DONE 결제 합 − FAILED 제외 환불 합` | REQUESTED/PROCESSING/UNKNOWN 금액도 예약해 이중 요청 차단 (6.4) |
| 결제 링크 발급 조건 | `paymentMethod=LINK`이고 예약금 > 0 | 전화 예약 현장·계좌 결제는 링크 없음 |
| 승선 체크 | `booking_passengers.version` + `operationId` 멱등 | 4.2 오프라인 동기화 명령 형식과 동일, 1단계는 온라인만 |
| 웹훅 이벤트 키 | `eventId` 우선, 없으면 `eventType:orderId:status:createdAt` | 7.3. 처리는 inbox 저장 후 PG 조회로 수렴 |
| Toss raw 저장 | 카드·고객 필드 제거 후 요약만 | 11.2 원문 payload 개인정보 미보존 |
| 광고성 알림 | 템플릿 `kind=PROMOTIONAL`은 워커가 발송 차단 | 9장. 동의·야간 요건 확인 전 |
| 토큰 저장(프론트) | 회원 access는 메모리, refresh는 HttpOnly 쿠키(`/api/v1/auth`), 게스트·booking 토큰은 sessionStorage | 11.1 |

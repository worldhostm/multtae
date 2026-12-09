-- 사람이 읽는 예약번호용 전역 시퀀스 (MT-YYMMDD-NNNN). 유니크는 bookings.booking_no 제약이 보장한다.
CREATE SEQUENCE IF NOT EXISTS booking_no_seq START 1;

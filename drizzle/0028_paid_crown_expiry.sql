ALTER TABLE "point_lots" ADD COLUMN "expired_remaining" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "point_lots" ADD COLUMN "expiry_notified_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "point_lots" ADD COLUMN "lapsed_at" timestamp (3) with time zone;--> statement-breakpoint
CREATE INDEX "point_lots_expired_idx" ON "point_lots" USING btree ("user_id") WHERE expired_remaining > 0;--> statement-breakpoint
-- 유료 크라운 유효기간: 충전한 날(한국 시각)부터 1년이 되는 날이 끝날 때까지 쓸 수 있다.
-- 약관 시행일(2026-12-07) 전에 충전한 분은 시행일에 충전한 것으로 본다(이용약관 부칙) → 2027-12-07 23:59:59.999(한국 시각)까지.
-- 이 마이그레이션 뒤에 이전 코드가 만든 유료 묶음(만료일 없음)은 일일 cron이 같은 계산으로 채운다(lib/paid-crowns.ts backfillPaidExpiry).
UPDATE "point_lots"
SET "expires_at" = ((greatest(("created_at" AT TIME ZONE 'Asia/Seoul')::date, DATE '2026-12-07') + INTERVAL '1 year' + INTERVAL '1 day') AT TIME ZONE 'Asia/Seoul') - INTERVAL '1 millisecond'
WHERE "kind" = 'paid' AND "expires_at" IS NULL;

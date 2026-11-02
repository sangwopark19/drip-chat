ALTER TABLE "orders" ADD COLUMN "bonus_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "rewarded_at" timestamp (3) with time zone;--> statement-breakpoint
-- 2026-11 전에 등록한 초대는 등록 때 이미 보상을 받았으므로 다시 주지 않는다.
UPDATE "referrals" SET "rewarded_at" = "created_at" WHERE "rewarded_at" IS NULL;

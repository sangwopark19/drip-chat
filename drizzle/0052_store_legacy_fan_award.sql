-- 이행 시점까지 생성된 대기 주문도 종전 기준을 보존한다. 기지급 원장에는 손대지 않는다.
ALTER TABLE "store_orders" ADD COLUMN "legacy_fan_award" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_orders" ALTER COLUMN "legacy_fan_award" SET DEFAULT false;

CREATE TABLE "ad_cost_syncs" (
	"channel" text PRIMARY KEY NOT NULL,
	"attempted_at" timestamp (3) with time zone,
	"succeeded_at" timestamp (3) with time zone,
	"through" date,
	"via" text,
	"issue" text,
	"script_key_hash" text
);
--> statement-breakpoint
ALTER TABLE "ad_cost_syncs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ad_daily_costs" ADD COLUMN "fixed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_daily_costs" ADD COLUMN "reported_amount" bigint;--> statement-breakpoint
ALTER TABLE "ad_daily_costs" ADD COLUMN "reported_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "ad_daily_costs" ADD COLUMN "reported_via" text;
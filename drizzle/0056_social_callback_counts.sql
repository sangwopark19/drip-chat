CREATE TABLE "social_callback_counts" (
	"day" text NOT NULL,
	"provider" text NOT NULL,
	"device" text NOT NULL,
	"outcome" text NOT NULL,
	"total" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "social_callback_counts_day_provider_device_outcome_pk" PRIMARY KEY("day","provider","device","outcome")
);
--> statement-breakpoint
ALTER TABLE "social_callback_counts" ENABLE ROW LEVEL SECURITY;
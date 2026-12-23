CREATE TABLE "fortune_daily_totals" (
	"day" text NOT NULL,
	"kind" text NOT NULL,
	"member" boolean NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"turns" integer DEFAULT 0 NOT NULL,
	"saves" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "fortune_daily_totals_day_kind_member_pk" PRIMARY KEY("day","kind","member")
);
--> statement-breakpoint
ALTER TABLE "fortune_daily_totals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "saju_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"birth_time" text,
	"calendar" text NOT NULL,
	"leap_month" boolean DEFAULT false NOT NULL,
	"result" jsonb NOT NULL,
	"rule_version" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "saju_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "saju_profiles" ADD CONSTRAINT "saju_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
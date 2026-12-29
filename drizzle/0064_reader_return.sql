CREATE TABLE "reader_daily" (
	"day" text NOT NULL,
	"metric" text NOT NULL,
	"total" integer NOT NULL,
	CONSTRAINT "reader_daily_day_metric_pk" PRIMARY KEY("day","metric")
);
--> statement-breakpoint
ALTER TABLE "reader_daily" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "return_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"day" text NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "return_reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "talk_opinions" (
	"day" text NOT NULL,
	"model_id" text NOT NULL,
	"answer" text NOT NULL,
	"total" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "talk_opinions_day_model_id_answer_pk" PRIMARY KEY("day","model_id","answer")
);
--> statement-breakpoint
ALTER TABLE "talk_opinions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "return_reminders" ADD CONSTRAINT "return_reminders_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "return_reminders_user_day_idx" ON "return_reminders" USING btree ("user_id","day");--> statement-breakpoint
CREATE INDEX "return_reminders_day_idx" ON "return_reminders" USING btree ("day");
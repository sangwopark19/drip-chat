CREATE TABLE "creator_grants" (
	"character_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"creator_id" text NOT NULL,
	"stars" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_grants_character_id_kind_pk" PRIMARY KEY("character_id","kind")
);
--> statement-breakpoint
ALTER TABLE "creator_grants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "characters" ADD COLUMN "boost_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "creator_earnings" ADD COLUMN "bonus_spent" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "creator_earnings" ADD COLUMN "rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_requests" ADD COLUMN "withholding" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payout_requests" ADD COLUMN "net" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "fan_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "founding_status" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "founding_since" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "founding_cohort" integer;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "founding_miss_months" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "creator_grants" ADD CONSTRAINT "creator_grants_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_grants" ADD CONSTRAINT "creator_grants_creator_id_user_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_grants_created_idx" ON "creator_grants" USING btree ("created_at");
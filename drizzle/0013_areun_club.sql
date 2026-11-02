CREATE TABLE "club_rewards" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"amount" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_rewards_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "club_rewards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_models" ADD COLUMN "early_tier" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_models" ADD COLUMN "early_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "club_tier" text DEFAULT 'knight' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "club_best_tier" text DEFAULT 'knight' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "club_grace" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "supporter_badge" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_active_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "welcome_back_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "welcome_back_notified_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "club_rewards" ADD CONSTRAINT "club_rewards_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
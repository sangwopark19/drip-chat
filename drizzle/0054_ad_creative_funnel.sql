CREATE TABLE "ad_daily_costs" (
	"creative" text NOT NULL,
	"day" date NOT NULL,
	"amount" bigint NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_daily_costs_creative_day_pk" PRIMARY KEY("creative","day")
);
--> statement-breakpoint
ALTER TABLE "ad_daily_costs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ad_guest_trials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" text NOT NULL,
	"guest_id" uuid,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"user_id" text,
	"room_id" uuid,
	"imported_through" timestamp (3) with time zone,
	CONSTRAINT "ad_guest_trials_guest_id_unique" UNIQUE("guest_id"),
	CONSTRAINT "ad_guest_trials_room_id_unique" UNIQUE("room_id")
);
--> statement-breakpoint
ALTER TABLE "ad_guest_trials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ad_guest_trials" ADD CONSTRAINT "ad_guest_trials_session_id_analytics_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."analytics_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_guest_trials" ADD CONSTRAINT "ad_guest_trials_guest_id_guest_chats_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guest_chats"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_guest_trials" ADD CONSTRAINT "ad_guest_trials_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_guest_trials" ADD CONSTRAINT "ad_guest_trials_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_guest_trials_session_idx" ON "ad_guest_trials" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "ad_guest_trials_first_idx" ON "ad_guest_trials" USING btree ("first_at");--> statement-breakpoint
CREATE INDEX "ad_guest_trials_user_idx" ON "ad_guest_trials" USING btree ("user_id");
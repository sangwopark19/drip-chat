CREATE TABLE "ai_budgets" (
	"pool" text NOT NULL,
	"month" date NOT NULL,
	"limit_micro" bigint DEFAULT 0 NOT NULL,
	"used_micro" bigint DEFAULT 0 NOT NULL,
	"reserved_micro" bigint DEFAULT 0 NOT NULL,
	"warned" boolean DEFAULT false NOT NULL,
	"stopped" boolean DEFAULT false NOT NULL,
	CONSTRAINT "ai_budgets_pool_month_pk" PRIMARY KEY("pool","month"),
	CONSTRAINT "budget_positive" CHECK ("ai_budgets"."used_micro">=0 and "ai_budgets"."reserved_micro">=0 and "ai_budgets"."limit_micro">=0)
);
--> statement-breakpoint
ALTER TABLE "ai_budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ai_calls" (
	"request_key" text PRIMARY KEY NOT NULL,
	"pool" text NOT NULL,
	"month" date NOT NULL,
	"kind" text NOT NULL,
	"generation" text,
	"upper_micro" bigint DEFAULT 0 NOT NULL,
	"actual_micro" bigint,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"room_id" uuid,
	"work_id" uuid,
	"install" uuid,
	"due" timestamp (3) with time zone NOT NULL,
	"expires" timestamp (3) with time zone NOT NULL,
	"state" text DEFAULT 'ready' NOT NULL,
	"reserved_at" timestamp (3) with time zone,
	"kst_day" date,
	"opt_out_hash" text,
	"consent_seq" integer,
	"read_seq" integer,
	CONSTRAINT "mobile_deliveries_opt_out_hash_unique" UNIQUE("opt_out_hash")
);
--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "push_devices" (
	"family" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"install" uuid NOT NULL,
	"digest" text NOT NULL,
	"seen" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_devices_install_unique" UNIQUE("install"),
	CONSTRAINT "push_devices_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
ALTER TABLE "push_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "push_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"reply" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "push_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_turn_commands" (
	"key" uuid NOT NULL,
	"user_id" text NOT NULL,
	"mac" text NOT NULL,
	"generation_id" text NOT NULL,
	"room_id" uuid NOT NULL,
	"receipt" jsonb,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_turn_commands_user_id_key_pk" PRIMARY KEY("user_id","key"),
	CONSTRAINT "mobile_turn_commands_generation_id_unique" UNIQUE("generation_id")
);
--> statement-breakpoint
ALTER TABLE "mobile_turn_commands" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ADD CONSTRAINT "mobile_deliveries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ADD CONSTRAINT "mobile_deliveries_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_family_mobile_sessions_id_fk" FOREIGN KEY ("family") REFERENCES "public"."mobile_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_preferences" ADD CONSTRAINT "push_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_turn_commands" ADD CONSTRAINT "mobile_turn_commands_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_turn_commands" ADD CONSTRAINT "mobile_turn_commands_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_one_check" ON "ai_calls" USING btree ("generation") WHERE "ai_calls"."kind"='check';--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_delivery_once" ON "mobile_deliveries" USING btree ("user_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_ad_day" ON "mobile_deliveries" USING btree ("user_id","kst_day") WHERE "mobile_deliveries"."kind" <> 'reply' and "mobile_deliveries"."reserved_at" is not null;--> statement-breakpoint
CREATE INDEX "mobile_dispatch_due" ON "mobile_deliveries" USING btree ("state","due");
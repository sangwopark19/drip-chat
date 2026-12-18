CREATE TABLE "mobile_controls" (
	"platform" text PRIMARY KEY NOT NULL,
	"min_build" integer DEFAULT 1 NOT NULL,
	"recommended_build" integer DEFAULT 1 NOT NULL,
	"available_build" integer DEFAULT 1 NOT NULL,
	"turns" boolean DEFAULT true NOT NULL,
	"store" boolean DEFAULT true NOT NULL,
	"ads" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "mobile_build_order" CHECK ("mobile_controls"."min_build">=1 and "mobile_controls"."min_build"<="mobile_controls"."recommended_build" and "mobile_controls"."min_build"<="mobile_controls"."available_build")
);
--> statement-breakpoint
ALTER TABLE "mobile_controls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_push_follows" (
	"user_id" text NOT NULL,
	"creator_id" text NOT NULL,
	CONSTRAINT "mobile_push_follows_user_id_creator_id_pk" PRIMARY KEY("user_id","creator_id")
);
--> statement-breakpoint
ALTER TABLE "mobile_push_follows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ADD COLUMN "family" uuid;--> statement-breakpoint
ALTER TABLE "mobile_push_follows" ADD CONSTRAINT "mobile_push_follows_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_push_follows" ADD CONSTRAINT "mobile_push_follows_creator_id_user_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ADD CONSTRAINT "mobile_deliveries_family_mobile_sessions_id_fk" FOREIGN KEY ("family") REFERENCES "public"."mobile_sessions"("id") ON DELETE set null ON UPDATE no action;
CREATE TABLE "apple_login_state" (
	"account" text PRIMARY KEY NOT NULL,
	"relay_disabled" timestamp (3) with time zone,
	"relay_updated" timestamp (3) with time zone,
	"revoked" timestamp (3) with time zone,
	"deleted" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "apple_login_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "oauth_revocations" ADD COLUMN "user_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "apple_login_state" ADD CONSTRAINT "apple_login_state_account_account_id_fk" FOREIGN KEY ("account") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_revocations" ADD CONSTRAINT "oauth_revocations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "oauth_revocations_user" ON "oauth_revocations" USING btree ("user_id");
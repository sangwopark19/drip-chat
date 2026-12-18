CREATE TABLE "oauth_revocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"sealed" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"due_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "oauth_revocations_provider" CHECK ("oauth_revocations"."provider" in ('google','kakao','apple'))
);
--> statement-breakpoint
ALTER TABLE "oauth_revocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "oauth_revocations_due" ON "oauth_revocations" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "oauth_revocations_expiry" ON "oauth_revocations" USING btree ("expires_at");
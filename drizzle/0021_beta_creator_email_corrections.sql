CREATE TABLE "beta_creator_email_corrections" (
	"previous_hash" text PRIMARY KEY NOT NULL,
	"corrected_hash" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "beta_creator_email_corrections" ENABLE ROW LEVEL SECURITY;
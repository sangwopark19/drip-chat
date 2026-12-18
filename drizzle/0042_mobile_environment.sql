CREATE TABLE "mobile_environment" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"realm" text NOT NULL,
	"environment_id" uuid NOT NULL,
	CONSTRAINT "mobile_environment_environment_id_unique" UNIQUE("environment_id"),
	CONSTRAINT "mobile_singleton" CHECK ("mobile_environment"."singleton")
);
--> statement-breakpoint
ALTER TABLE "mobile_environment" ENABLE ROW LEVEL SECURITY;
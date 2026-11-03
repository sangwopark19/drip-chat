CREATE TABLE "storage_deletions" (
	"key" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "storage_deletions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "messages_audio_url_idx" ON "messages" USING btree (("audio"->>'url')) WHERE "messages"."audio" is not null;
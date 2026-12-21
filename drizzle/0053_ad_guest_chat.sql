CREATE TABLE "guest_chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_hash" text NOT NULL,
	"scene" text NOT NULL,
	"turns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pending" uuid,
	"pending_until" timestamp with time zone,
	"room_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "guest_chats_owner_hash_unique" UNIQUE("owner_hash")
);
--> statement-breakpoint
ALTER TABLE "guest_chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "ad_scene" text;--> statement-breakpoint
CREATE INDEX "guest_chats_expiry_idx" ON "guest_chats" USING btree ("expires_at");
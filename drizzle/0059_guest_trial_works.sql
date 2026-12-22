ALTER TABLE "guest_chats" DROP CONSTRAINT "guest_chats_owner_hash_unique";--> statement-breakpoint
ALTER TABLE "guest_chats" ADD COLUMN "character_id" uuid DEFAULT 'dab8d2e7-ce74-42bb-a83f-8f20672f5f6f' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "guest_chats_owner_work_idx" ON "guest_chats" USING btree ("owner_hash","character_id");
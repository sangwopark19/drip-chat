ALTER TABLE "chat_rooms" ADD COLUMN "guest_turns" integer;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "resume_hint" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "reader_submit" boolean;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "room_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_room_idx" ON "orders" USING btree ("room_id") WHERE "orders"."room_id" is not null;
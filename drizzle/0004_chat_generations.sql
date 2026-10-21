CREATE TABLE "chat_generations" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"message_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'streaming' NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"stop_requested" boolean DEFAULT false NOT NULL,
	"with_image" boolean DEFAULT false NOT NULL,
	"image_claimed" boolean DEFAULT false NOT NULL,
	"refunded" boolean DEFAULT false NOT NULL,
	"finished_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_generations" ADD CONSTRAINT "chat_generations_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_generations_streaming_idx" ON "chat_generations" USING btree ("room_id") WHERE "chat_generations"."status" = 'streaming';--> statement-breakpoint
CREATE INDEX "chat_generations_room_idx" ON "chat_generations" USING btree ("room_id","created_at");
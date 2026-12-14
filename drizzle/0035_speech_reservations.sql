CREATE TABLE "speech_reservations" (
	"token" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"message_id" text NOT NULL,
	"spent" jsonb NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "speech_reservations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "speech_reservations" ADD CONSTRAINT "speech_reservations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speech_reservations_expiry_idx" ON "speech_reservations" USING btree ("expires_at");
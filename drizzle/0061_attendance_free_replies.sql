CREATE TABLE "free_reply_uses" (
	"user_id" text NOT NULL,
	"generation_id" text NOT NULL,
	"day" text NOT NULL,
	"model_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_reply_uses_user_id_generation_id_pk" PRIMARY KEY("user_id","generation_id")
);
--> statement-breakpoint
ALTER TABLE "free_reply_uses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "free_reply_uses" ADD CONSTRAINT "free_reply_uses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "free_reply_uses_day_idx" ON "free_reply_uses" USING btree ("user_id","day");
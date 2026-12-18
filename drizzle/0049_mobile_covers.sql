CREATE TABLE "mobile_covers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"policy" text NOT NULL,
	"sealed" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_covers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_covers" ADD CONSTRAINT "mobile_covers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mobile_covers_owner" ON "mobile_covers" USING btree ("user_id","created_at");
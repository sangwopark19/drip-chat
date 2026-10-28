CREATE TABLE "billing_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"provider" text NOT NULL,
	"mx_id" text NOT NULL,
	"cust_no" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"bill_key" text,
	"issuer" text,
	"card_no" text,
	"check_card" boolean DEFAULT false NOT NULL,
	"agreed_at" timestamp (3) with time zone NOT NULL,
	"registered_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_cards_cust_no_unique" UNIQUE("cust_no")
);
--> statement-breakpoint
ALTER TABLE "billing_cards" ADD CONSTRAINT "billing_cards_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_cards_user_idx" ON "billing_cards" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_cards_active_idx" ON "billing_cards" USING btree ("user_id") WHERE "billing_cards"."status" = 'active';
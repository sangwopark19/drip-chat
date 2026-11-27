CREATE TABLE "beta_creator_recipients" (
	"email_hash" text PRIMARY KEY NOT NULL,
	"granted_user_id" text,
	"granted_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "beta_creator_recipients_granted_user_id_unique" UNIQUE("granted_user_id")
);
--> statement-breakpoint
ALTER TABLE "beta_creator_recipients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "point_history_corrections" (
	"transaction_id" uuid PRIMARY KEY NOT NULL,
	"display_balance_after" integer
);
--> statement-breakpoint
ALTER TABLE "point_history_corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "beta_creator_recipients" ADD CONSTRAINT "beta_creator_recipients_granted_user_id_user_id_fk" FOREIGN KEY ("granted_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_history_corrections" ADD CONSTRAINT "point_history_corrections_transaction_id_point_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."point_transactions"("id") ON DELETE cascade ON UPDATE no action;
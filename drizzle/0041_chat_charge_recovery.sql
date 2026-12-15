CREATE TABLE "chat_charge_reservations" (
	"transaction_id" uuid PRIMARY KEY NOT NULL,
	"spent" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_charge_reservations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_generations" ADD COLUMN "charge_id" uuid;--> statement-breakpoint
ALTER TABLE "point_transactions" ADD COLUMN "chat_charge_id" uuid;--> statement-breakpoint
ALTER TABLE "point_transactions" ADD COLUMN "chat_charged_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "chat_charge_reservations" ADD CONSTRAINT "chat_charge_reservations_transaction_id_point_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."point_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_generations_charge_idx" ON "chat_generations" USING btree ("charge_id") WHERE "chat_generations"."charge_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "point_tx_chat_charge_idx" ON "point_transactions" USING btree ("chat_charge_id","type") WHERE "point_transactions"."chat_charge_id" is not null;
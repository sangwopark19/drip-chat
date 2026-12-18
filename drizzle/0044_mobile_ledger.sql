CREATE TABLE "financial_effects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"effect_key" text NOT NULL,
	"user_id" text,
	"kind" text NOT NULL,
	"amount" integer NOT NULL,
	"order_id" text,
	"donation_id" uuid,
	"star_tx" uuid,
	"source_ref" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_effects_effect_key_unique" UNIQUE("effect_key"),
	CONSTRAINT "financial_effects_star_tx_unique" UNIQUE("star_tx")
);
--> statement-breakpoint
ALTER TABLE "financial_effects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lot_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_key" text NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"tx" uuid,
	"lot" uuid,
	"lot_ref" uuid NOT NULL,
	"order_id" text,
	"donation" uuid,
	"charge" uuid,
	"available_delta" integer DEFAULT 0 NOT NULL,
	"expired_delta" integer DEFAULT 0 NOT NULL,
	"held_delta" integer DEFAULT 0 NOT NULL,
	"usage_delta" integer DEFAULT 0 NOT NULL,
	"revoked_delta" integer DEFAULT 0 NOT NULL,
	"gap_delta" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lot_entries_kind" CHECK ("lot_entries"."kind" in ('grant','spend','hold','commit','refund','expire','restore','adjust')),
	CONSTRAINT "lot_entries_conserved" CHECK ("lot_entries"."kind"='grant' or "lot_entries"."available_delta"+"lot_entries"."expired_delta"+"lot_entries"."held_delta"+"lot_entries"."usage_delta"+"lot_entries"."revoked_delta"="lot_entries"."gap_delta")
);
--> statement-breakpoint
ALTER TABLE "lot_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payout_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payout" uuid NOT NULL,
	"effect" uuid NOT NULL,
	"stars" integer NOT NULL,
	"released_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_allocation_positive" CHECK ("payout_allocations"."stars">0)
);
--> statement-breakpoint
ALTER TABLE "payout_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "store_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"txn" uuid NOT NULL,
	"event" uuid NOT NULL,
	"revision" integer NOT NULL,
	"before_won" integer NOT NULL,
	"after_won" integer NOT NULL,
	"units_delta" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_adjustments_event_unique" UNIQUE("event"),
	CONSTRAINT "store_adjustment_fields" CHECK ("store_adjustments"."before_won">=0 and "store_adjustments"."after_won">=0 and "store_adjustments"."before_won"<>"store_adjustments"."after_won")
);
--> statement-breakpoint
ALTER TABLE "store_adjustments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "store_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_mac" text NOT NULL,
	"txn" uuid NOT NULL,
	"revision" integer NOT NULL,
	"facts_mac" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_events_event_mac_unique" UNIQUE("event_mac")
);
--> statement-breakpoint
ALTER TABLE "store_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "store_orders" (
	"order_id" text PRIMARY KEY NOT NULL,
	"command_id" uuid NOT NULL,
	"store" text NOT NULL,
	"app" text NOT NULL,
	"realm" text NOT NULL,
	"binding" text NOT NULL,
	"sku" text NOT NULL,
	"version" integer NOT NULL,
	"won" integer NOT NULL,
	"paid" integer NOT NULL,
	"bonus" integer NOT NULL,
	"duration_seconds" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_orders_command_id_unique" UNIQUE("command_id"),
	CONSTRAINT "store_order_fields" CHECK ("store_orders"."store" in ('apple','play') and "store_orders"."won">0 and "store_orders"."version">0 and "store_orders"."bonus">=0
    and (("store_orders"."paid">0 and "store_orders"."duration_seconds"=0) or ("store_orders"."paid"=0 and "store_orders"."bonus"=0 and "store_orders"."duration_seconds"=2592000)))
);
--> statement-breakpoint
ALTER TABLE "store_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "store_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" text NOT NULL,
	"external_mac" text NOT NULL,
	"state" text NOT NULL,
	"finish" text NOT NULL,
	"revision" integer NOT NULL,
	"purchased_at" timestamp (3) with time zone,
	"verified_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_transactions_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "store_transactions_external_mac_unique" UNIQUE("external_mac"),
	CONSTRAINT "store_tx_state" CHECK ("store_transactions"."state" in ('pending','granted','revoked','review') and "store_transactions"."finish" in ('none','apple_finish','play_consume','play_acknowledge','done') and "store_transactions"."revision">0)
);
--> statement-breakpoint
ALTER TABLE "store_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "financial_effects" ADD CONSTRAINT "financial_effects_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_effects" ADD CONSTRAINT "financial_effects_donation_id_donations_id_fk" FOREIGN KEY ("donation_id") REFERENCES "public"."donations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_effects" ADD CONSTRAINT "financial_effects_star_tx_star_transactions_id_fk" FOREIGN KEY ("star_tx") REFERENCES "public"."star_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lot_entries" ADD CONSTRAINT "lot_entries_tx_point_transactions_id_fk" FOREIGN KEY ("tx") REFERENCES "public"."point_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lot_entries" ADD CONSTRAINT "lot_entries_lot_point_lots_id_fk" FOREIGN KEY ("lot") REFERENCES "public"."point_lots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_allocations" ADD CONSTRAINT "payout_allocations_payout_payout_requests_id_fk" FOREIGN KEY ("payout") REFERENCES "public"."payout_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_allocations" ADD CONSTRAINT "payout_allocations_effect_financial_effects_id_fk" FOREIGN KEY ("effect") REFERENCES "public"."financial_effects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_adjustments" ADD CONSTRAINT "store_adjustments_txn_store_transactions_id_fk" FOREIGN KEY ("txn") REFERENCES "public"."store_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_adjustments" ADD CONSTRAINT "store_adjustments_event_store_events_id_fk" FOREIGN KEY ("event") REFERENCES "public"."store_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_events" ADD CONSTRAINT "store_events_txn_store_transactions_id_fk" FOREIGN KEY ("txn") REFERENCES "public"."store_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_transactions" ADD CONSTRAINT "store_transactions_order_id_store_orders_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."store_orders"("order_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "financial_effects_user" ON "financial_effects" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "financial_effects_order" ON "financial_effects" USING btree ("order_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "lot_entries_event" ON "lot_entries" USING btree ("event_key","seq");--> statement-breakpoint
CREATE INDEX "lot_entries_ref" ON "lot_entries" USING btree ("lot_ref","created_at");--> statement-breakpoint
CREATE INDEX "lot_entries_order" ON "lot_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "lot_entries_tx" ON "lot_entries" USING btree ("tx");--> statement-breakpoint
CREATE INDEX "lot_entries_donation" ON "lot_entries" USING btree ("donation") WHERE "lot_entries"."donation" is not null;--> statement-breakpoint
CREATE INDEX "lot_entries_charge" ON "lot_entries" USING btree ("charge") WHERE "lot_entries"."charge" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_allocation_key" ON "payout_allocations" USING btree ("payout","effect");--> statement-breakpoint
CREATE INDEX "payout_allocation_effect" ON "payout_allocations" USING btree ("effect");--> statement-breakpoint
CREATE UNIQUE INDEX "store_adjustments_seq" ON "store_adjustments" USING btree ("txn","revision");--> statement-breakpoint
CREATE INDEX "store_events_tx" ON "store_events" USING btree ("txn","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "store_apple_token" ON "store_orders" USING btree ("binding") WHERE "store_orders"."store"='apple';--> statement-breakpoint
CREATE INDEX "store_tx_pending" ON "store_transactions" USING btree ("finish","verified_at");
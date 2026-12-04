CREATE TABLE "order_refunds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"admin_id" text,
	"reason" text NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"previous_amount" integer NOT NULL,
	"amount" integer NOT NULL,
	"fee" integer NOT NULL,
	"lots" jsonb NOT NULL,
	"pass_id" uuid,
	"result" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_refunds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refunded_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "point_lots" ADD COLUMN "order_id" text;--> statement-breakpoint
ALTER TABLE "point_lots" ADD COLUMN "reward_order_id" text;--> statement-breakpoint
ALTER TABLE "star_transactions" ADD COLUMN "order_id" text;--> statement-breakpoint
ALTER TABLE "user_passes" ADD COLUMN "refund_held" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_admin_id_user_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_refunds_history_idx" ON "order_refunds" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "order_refunds_pending_idx" ON "order_refunds" USING btree ("order_id") WHERE status = 'pending';--> statement-breakpoint
ALTER TABLE "point_lots" ADD CONSTRAINT "point_lots_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_lots" ADD CONSTRAINT "point_lots_reward_order_id_orders_id_fk" FOREIGN KEY ("reward_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "star_transactions" ADD CONSTRAINT "star_transactions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "point_lots_order_idx" ON "point_lots" USING btree ("order_id") WHERE order_id is not null;--> statement-breakpoint
CREATE INDEX "point_lots_reward_order_idx" ON "point_lots" USING btree ("reward_order_id") WHERE reward_order_id is not null;--> statement-breakpoint
CREATE INDEX "star_tx_order_idx" ON "star_transactions" USING btree ("order_id") WHERE order_id is not null;
CREATE TABLE "ax_read_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outcome" text NOT NULL,
	"table_name" text,
	"column_names" jsonb,
	"filter_columns" jsonb,
	"row_count" integer,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ax_read_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "ax_read_log_created_idx" ON "ax_read_log" USING btree ("created_at");
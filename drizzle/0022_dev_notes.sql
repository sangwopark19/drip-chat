CREATE TABLE "dev_note_threads" (
	"note_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"notified_at" timestamp (3) with time zone,
	CONSTRAINT "dev_note_threads_note_id_thread_id_pk" PRIMARY KEY("note_id","thread_id")
);
--> statement-breakpoint
ALTER TABLE "dev_note_threads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dev_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"published_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dev_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dev_roadmap" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'reviewing' NOT NULL,
	"requested" boolean DEFAULT true NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dev_roadmap" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "dev_note_threads" ADD CONSTRAINT "dev_note_threads_note_id_dev_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."dev_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dev_note_threads" ADD CONSTRAINT "dev_note_threads_thread_id_feedback_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."feedback_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dev_note_threads_thread_idx" ON "dev_note_threads" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "dev_notes_published_idx" ON "dev_notes" USING btree ("published","published_at");--> statement-breakpoint
CREATE INDEX "dev_roadmap_visible_idx" ON "dev_roadmap" USING btree ("visible","sort_order");
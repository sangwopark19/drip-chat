CREATE TABLE "store_inbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_mac" text NOT NULL,
	"store" text NOT NULL,
	"realm" text NOT NULL,
	"kind" text NOT NULL,
	"sealed" text,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "store_inbox_event_mac_unique" UNIQUE("event_mac"),
	CONSTRAINT "store_inbox_fields" CHECK ("store_inbox"."store" in ('apple','play') and "store_inbox"."attempts">=0
      and (("store_inbox"."state"='done' and "store_inbox"."sealed" is null and "store_inbox"."completed_at" is not null)
        or ("store_inbox"."state" in ('queued','review') and "store_inbox"."sealed" is not null and "store_inbox"."completed_at" is null)))
);
--> statement-breakpoint
ALTER TABLE "store_inbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_media_payloads" (
	"job_id" uuid PRIMARY KEY NOT NULL,
	"sealed" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_media_payloads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_media_pending" (
	"job_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"spent" jsonb,
	"speech_id" text,
	"counters" jsonb NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_media_pending" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_deliveries" ADD COLUMN "outcome_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "push_devices" ADD COLUMN "encrypted_token" text;--> statement-breakpoint
ALTER TABLE "mobile_media_payloads" ADD CONSTRAINT "mobile_media_payloads_job_id_mobile_media_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."mobile_media_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_pending" ADD CONSTRAINT "mobile_media_pending_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_inbox_ready" ON "store_inbox" USING btree ("realm","state","available_at");--> statement-breakpoint
CREATE INDEX "mobile_media_pending_expiry" ON "mobile_media_pending" USING btree ("expires_at");
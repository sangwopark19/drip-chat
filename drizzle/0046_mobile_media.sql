CREATE TABLE "mobile_media_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"room_id" uuid NOT NULL,
	"work_version" uuid NOT NULL,
	"message_id" text NOT NULL,
	"version" uuid NOT NULL,
	"kind" text NOT NULL,
	"state" text NOT NULL,
	"media_ref" uuid,
	"policy" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_media_jobs_media_ref_unique" UNIQUE("media_ref"),
	CONSTRAINT "mobile_media_result" CHECK ("mobile_media_jobs"."kind" in ('scene','voice','suggest') and "mobile_media_jobs"."state" in ('done','rejected')
    and (("mobile_media_jobs"."state"='done' and "mobile_media_jobs"."kind"<>'suggest') = ("mobile_media_jobs"."media_ref" is not null)))
);
--> statement-breakpoint
ALTER TABLE "mobile_media_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_media_receipts" (
	"user_id" text NOT NULL,
	"key" uuid NOT NULL,
	"job_id" uuid,
	"digest" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_media_receipts_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
ALTER TABLE "mobile_media_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mobile_media_jobs" ADD CONSTRAINT "mobile_media_jobs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_jobs" ADD CONSTRAINT "mobile_media_jobs_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_jobs" ADD CONSTRAINT "mobile_media_jobs_work_version_work_versions_id_fk" FOREIGN KEY ("work_version") REFERENCES "public"."work_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_jobs" ADD CONSTRAINT "mobile_media_jobs_message_id_mobile_message_checks_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."mobile_message_checks"("message_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_receipts" ADD CONSTRAINT "mobile_media_receipts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_media_receipts" ADD CONSTRAINT "mobile_media_receipts_job_id_mobile_media_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."mobile_media_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_media_source" ON "mobile_media_jobs" USING btree ("user_id","message_id","version","kind","work_version","policy");--> statement-breakpoint
CREATE INDEX "mobile_media_album" ON "mobile_media_jobs" USING btree ("user_id","room_id");--> statement-breakpoint
CREATE INDEX "mobile_media_receipt_job" ON "mobile_media_receipts" USING btree ("job_id");
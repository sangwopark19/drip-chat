CREATE TABLE "consent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"subject" uuid NOT NULL,
	"topic" text NOT NULL,
	"action" text NOT NULL,
	"manifest_hash" text NOT NULL,
	"channel" text NOT NULL,
	"seq" integer NOT NULL,
	"notice_due" timestamp (3) with time zone,
	"notified_at" timestamp (3) with time zone,
	"confirm_due" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_event_choice" CHECK ("consent_events"."topic" in ('chat_memory','image','voice','ad','night')
    and "consent_events"."action" in ('allow','refuse','revoke') and "consent_events"."seq" > 0)
);
--> statement-breakpoint
ALTER TABLE "consent_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "consent_heads" (
	"user_id" text NOT NULL,
	"topic" text NOT NULL,
	"event_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	CONSTRAINT "consent_heads_user_id_topic_pk" PRIMARY KEY("user_id","topic")
);
--> statement-breakpoint
ALTER TABLE "consent_heads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "consent_manifests" (
	"hash" text PRIMARY KEY NOT NULL,
	"topic" text NOT NULL,
	"copy_version" text NOT NULL,
	"recipients" jsonb NOT NULL,
	"purposes" jsonb NOT NULL,
	"fields" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consent_manifests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"subject" uuid DEFAULT gen_random_uuid() NOT NULL,
	"age_band" text,
	"age_source" text,
	"checked_at" timestamp (3) with time zone,
	"valid_until" timestamp (3) with time zone,
	"age_rev" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_accounts_subject_unique" UNIQUE("subject"),
	CONSTRAINT "mobile_age_complete" CHECK ((
    ("mobile_accounts"."age_band" is null and "mobile_accounts"."age_source" is null and "mobile_accounts"."checked_at" is null and "mobile_accounts"."valid_until" is null)
    or ("mobile_accounts"."age_band" is not null and "mobile_accounts"."age_band" in ('under15','15_18','19_plus')
        and "mobile_accounts"."age_source" is not null and "mobile_accounts"."age_source" in ('declared','verified') and "mobile_accounts"."checked_at" is not null)
  ))
);
--> statement-breakpoint
ALTER TABLE "mobile_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_installs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"realm" text NOT NULL,
	"proof_hash" text NOT NULL,
	"platform" text NOT NULL,
	"epoch" integer DEFAULT 0 NOT NULL,
	"disabled_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_installs_proof_hash_unique" UNIQUE("proof_hash"),
	CONSTRAINT "mobile_install_platform" CHECK ("mobile_installs"."platform" in ('ios','android'))
);
--> statement-breakpoint
ALTER TABLE "mobile_installs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_secrets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family" uuid NOT NULL,
	"kind" text NOT NULL,
	"digest" text NOT NULL,
	"csrf_hash" text,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"used_at" timestamp (3) with time zone,
	"rotation_key" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_secrets_digest_unique" UNIQUE("digest"),
	CONSTRAINT "mobile_secret_kind" CHECK (("mobile_secrets"."kind" in ('access','refresh') and "mobile_secrets"."csrf_hash" is null)
    or ("mobile_secrets"."kind" = 'view' and "mobile_secrets"."csrf_hash" is not null))
);
--> statement-breakpoint
ALTER TABLE "mobile_secrets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"install" uuid NOT NULL,
	"realm" text NOT NULL,
	"build" integer NOT NULL,
	"scope" text NOT NULL,
	"epoch" integer NOT NULL,
	"revoke_hash" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"revoked_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_sessions_revoke_hash_unique" UNIQUE("revoke_hash"),
	CONSTRAINT "mobile_session_scope" CHECK (("mobile_sessions"."scope" = 'guest' and "mobile_sessions"."user_id" is null)
    or ("mobile_sessions"."scope" in ('member','withdrawal') and "mobile_sessions"."user_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "mobile_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family" uuid NOT NULL,
	"purpose" text NOT NULL,
	"digest" text NOT NULL,
	"challenge" text NOT NULL,
	"user_id" text,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"consumed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mobile_tickets_digest_unique" UNIQUE("digest"),
	CONSTRAINT "mobile_ticket_purpose" CHECK ("mobile_tickets"."purpose" in ('view','login','callback','reauth','identity','confirmation'))
);
--> statement-breakpoint
ALTER TABLE "mobile_tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "evidence_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_ref" uuid NOT NULL,
	"actor" text,
	"action" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "evidence_audit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "message_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"target" text NOT NULL,
	"version" text NOT NULL,
	"reason" text NOT NULL,
	"sealed" text,
	"assignee" text,
	"closed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_case_purged" CHECK (("message_cases"."sealed" is null) = ("message_cases"."closed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "message_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_message_checks" (
	"message_id" text PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"version" uuid DEFAULT gen_random_uuid() NOT NULL,
	"digest" text NOT NULL,
	"policy" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_message_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_review_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"actor" text,
	"reason" text NOT NULL,
	"verdict" text NOT NULL,
	"applied" boolean NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_review_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "room_classifications" (
	"room_id" uuid PRIMARY KEY NOT NULL,
	"adult_seen" boolean NOT NULL,
	"scenario_key" text,
	"alias" text,
	"memory_digest" text,
	"memory_policy" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_classifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "room_positions" (
	"user_id" text NOT NULL,
	"install" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"message_id" text,
	"offset" integer NOT NULL,
	"seq" integer NOT NULL,
	"read_seq" integer NOT NULL,
	"foreground" boolean NOT NULL,
	"heartbeat" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"rev" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_positions_user_id_install_room_id_pk" PRIMARY KEY("user_id","install","room_id"),
	CONSTRAINT "room_positions_valid" CHECK ("room_positions"."seq" >= 0 and "room_positions"."read_seq" >= 0 and "room_positions"."rev" > 0)
);
--> statement-breakpoint
ALTER TABLE "room_positions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mobile_scene_intents" (
	"digest" text PRIMARY KEY NOT NULL,
	"install" uuid NOT NULL,
	"user_id" text,
	"version_id" uuid NOT NULL,
	"scene_key" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"consumed_at" timestamp (3) with time zone,
	"room_id" uuid,
	"request_hash" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mobile_scene_intents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "version_assets" (
	"version_id" uuid NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "version_assets_version_id_url_pk" PRIMARY KEY("version_id","url")
);
--> statement-breakpoint
ALTER TABLE "version_assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "work_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"source" jsonb NOT NULL,
	"digest" text NOT NULL,
	"policy" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_versions_valid" CHECK ("work_versions"."number" > 0 and "work_versions"."state" in ('pending','approved','limited','rejected','stale')
    and (not "work_versions"."active" or "work_versions"."state" = 'approved'))
);
--> statement-breakpoint
ALTER TABLE "work_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_manifest_hash_consent_manifests_hash_fk" FOREIGN KEY ("manifest_hash") REFERENCES "public"."consent_manifests"("hash") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_heads" ADD CONSTRAINT "consent_heads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_heads" ADD CONSTRAINT "consent_heads_event_id_consent_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."consent_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_accounts" ADD CONSTRAINT "mobile_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_secrets" ADD CONSTRAINT "mobile_secrets_family_mobile_sessions_id_fk" FOREIGN KEY ("family") REFERENCES "public"."mobile_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_sessions" ADD CONSTRAINT "mobile_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_sessions" ADD CONSTRAINT "mobile_sessions_install_mobile_installs_id_fk" FOREIGN KEY ("install") REFERENCES "public"."mobile_installs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_tickets" ADD CONSTRAINT "mobile_tickets_family_mobile_sessions_id_fk" FOREIGN KEY ("family") REFERENCES "public"."mobile_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_tickets" ADD CONSTRAINT "mobile_tickets_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_audit" ADD CONSTRAINT "evidence_audit_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_cases" ADD CONSTRAINT "message_cases_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_cases" ADD CONSTRAINT "message_cases_assignee_user_id_fk" FOREIGN KEY ("assignee") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_message_checks" ADD CONSTRAINT "mobile_message_checks_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_message_checks" ADD CONSTRAINT "mobile_message_checks_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_review_decisions" ADD CONSTRAINT "mobile_review_decisions_version_id_work_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."work_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_review_decisions" ADD CONSTRAINT "mobile_review_decisions_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_classifications" ADD CONSTRAINT "room_classifications_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_positions" ADD CONSTRAINT "room_positions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_positions" ADD CONSTRAINT "room_positions_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_positions" ADD CONSTRAINT "room_positions_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_scene_intents" ADD CONSTRAINT "mobile_scene_intents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_scene_intents" ADD CONSTRAINT "mobile_scene_intents_version_id_work_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."work_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobile_scene_intents" ADD CONSTRAINT "mobile_scene_intents_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_assets" ADD CONSTRAINT "version_assets_version_id_work_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."work_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_versions" ADD CONSTRAINT "work_versions_work_id_characters_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consent_event_order" ON "consent_events" USING btree ("subject","topic","seq");--> statement-breakpoint
CREATE INDEX "consent_event_user" ON "consent_events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "consent_event_notice" ON "consent_events" USING btree ("notice_due") WHERE "consent_events"."notified_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_refresh_active" ON "mobile_secrets" USING btree ("family") WHERE "mobile_secrets"."kind" = 'refresh' and "mobile_secrets"."used_at" is null;--> statement-breakpoint
CREATE INDEX "mobile_secret_family" ON "mobile_secrets" USING btree ("family","kind","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_session_active" ON "mobile_sessions" USING btree ("install") WHERE "mobile_sessions"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "mobile_session_user" ON "mobile_sessions" USING btree ("user_id","revoked_at");--> statement-breakpoint
CREATE INDEX "mobile_session_expiry" ON "mobile_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "mobile_ticket_expiry" ON "mobile_tickets" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "mobile_ticket_family" ON "mobile_tickets" USING btree ("family");--> statement-breakpoint
CREATE INDEX "evidence_audit_case" ON "evidence_audit" USING btree ("case_ref","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_case_version" ON "message_cases" USING btree ("user_id","target","version");--> statement-breakpoint
CREATE INDEX "message_case_open" ON "message_cases" USING btree ("closed_at","created_at");--> statement-breakpoint
CREATE INDEX "mobile_checked_in_room" ON "mobile_message_checks" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "mobile_review_by_version" ON "mobile_review_decisions" USING btree ("version_id","created_at");--> statement-breakpoint
CREATE INDEX "room_positions_active" ON "room_positions" USING btree ("room_id","foreground","heartbeat");--> statement-breakpoint
CREATE INDEX "mobile_scene_expiry" ON "mobile_scene_intents" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "version_assets_by_url" ON "version_assets" USING btree ("url");--> statement-breakpoint
CREATE UNIQUE INDEX "work_versions_work_number" ON "work_versions" USING btree ("work_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "work_versions_live" ON "work_versions" USING btree ("work_id") WHERE "work_versions"."active";--> statement-breakpoint
CREATE INDEX "work_versions_queue" ON "work_versions" USING btree ("state","created_at");--> statement-breakpoint
-- 구 웹 쓰기 경로에서도 성인 승격 이력과 판정 무효화는 사용자 변경과 한 트랜잭션이다.
CREATE FUNCTION mobile_work_visibility_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_adult AND NOT OLD.is_adult THEN
    INSERT INTO room_classifications (room_id, adult_seen)
      SELECT id, true FROM chat_rooms WHERE character_id = NEW.id
      ON CONFLICT (room_id) DO UPDATE SET adult_seen = true, memory_digest = NULL;
  END IF;
  IF NEW.is_adult OR NEW.status <> 'published' OR NEW.visibility = 'private'
      OR NEW.moderation <> 'ok' OR NEW.creator_id <> OLD.creator_id THEN
    UPDATE work_versions SET active = false,
      state = CASE WHEN state = 'pending' THEN 'stale' ELSE state END
      WHERE work_id = NEW.id AND (active OR state = 'pending');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER mobile_work_visibility AFTER UPDATE OF is_adult, status, visibility, moderation, creator_id
ON characters FOR EACH ROW EXECUTE FUNCTION mobile_work_visibility_change();
--> statement-breakpoint
CREATE FUNCTION mobile_room_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT is_adult FROM characters WHERE id = NEW.character_id FOR SHARE)
     OR (NEW.branched_from IS NOT NULL AND NOT EXISTS (
        SELECT FROM room_classifications WHERE room_id = NEW.branched_from AND NOT adult_seen)) THEN
    INSERT INTO room_classifications (room_id, adult_seen) VALUES (NEW.id, true)
      ON CONFLICT (room_id) DO UPDATE SET adult_seen = true, memory_digest = NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER mobile_room_history_created AFTER INSERT ON chat_rooms FOR EACH ROW EXECUTE FUNCTION mobile_room_history();
--> statement-breakpoint
CREATE FUNCTION mobile_clear_context() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'chat_rooms' THEN
    IF NEW.memory_book IS DISTINCT FROM OLD.memory_book THEN
      UPDATE room_classifications SET memory_digest = NULL WHERE room_id = OLD.id AND memory_digest IS NOT NULL;
    END IF;
  ELSE
    DELETE FROM mobile_message_checks WHERE message_id = OLD.id;
    UPDATE room_classifications SET memory_digest = NULL WHERE room_id = OLD.room_id AND memory_digest IS NOT NULL;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER mobile_changed_memory AFTER UPDATE OF memory_book ON chat_rooms
FOR EACH ROW EXECUTE FUNCTION mobile_clear_context();
--> statement-breakpoint
CREATE TRIGGER mobile_changed_message AFTER UPDATE OF content, role, room_id, edited_at OR DELETE ON messages
FOR EACH ROW EXECUTE FUNCTION mobile_clear_context();

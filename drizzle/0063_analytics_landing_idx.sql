-- 운영은 이 표가 커서 scripts/ops/2026-12-28-analytics-landing-idx.sql로 저장을 막지 않고 먼저 만든다. 그러면 여기서는 건너뛴다.
-- 먼저 만들다 끊기면 쓸 수 없는 색인이 남아 IF NOT EXISTS가 그냥 지나가므로, 그때만 지우고 다시 만든다.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = to_regclass('public.analytics_sessions_landing_idx') AND NOT indisvalid) THEN
    DROP INDEX public.analytics_sessions_landing_idx;
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analytics_sessions_landing_idx" ON "analytics_sessions" USING btree ("landing_path","started_at") WHERE "analytics_sessions"."landing_path" <> '/tags';

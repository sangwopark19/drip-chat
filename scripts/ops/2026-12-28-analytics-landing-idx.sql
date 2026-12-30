-- 제작자 통계의 작품별 유입 색인(마이그레이션 0063)을 방문 저장을 막지 않고 먼저 만든다. 0063이 든 배포의 '운영 반영' 전에 실행한다.
-- 0063의 일반 CREATE INDEX는 표를 다 읽는 동안 방문 저장(/api/collect)을 막는다. 여기서 먼저 만들면 0063은 건너뛴다.
-- 이 파일은 한 문장이어야 한다(CONCURRENTLY는 트랜잭션 안에서 실행되지 않는다). 이전 코드는 이 색인 없이도 그대로 돈다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-28-analytics-landing-idx.sql   (두 번 실행해도 결과가 같다)
-- 실행 후 확인(true여야 한다. false면 만들다 끊긴 것이고 0063이 지우고 다시 만든다):
--   SELECT indisvalid FROM pg_index WHERE indexrelid = 'public.analytics_sessions_landing_idx'::regclass;
-- 되돌리기: DROP INDEX CONCURRENTLY IF EXISTS public.analytics_sessions_landing_idx;
CREATE INDEX CONCURRENTLY IF NOT EXISTS "analytics_sessions_landing_idx" ON "analytics_sessions" USING btree ("landing_path","started_at") WHERE "analytics_sessions"."landing_path" <> '/tags';

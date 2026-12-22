-- 2026-12-22-model-lineup-pricing.sql을 되돌린다: 가격·노출·순서를 실행 전으로, 옮긴 대화방·작품·초안을 원래 모델로.
--
-- 답변당 크라운이 다시 오르는 변경이다. 실행 전에 공지한다. Helium만 문제라면 이 파일 대신 관리자 화면에서 Helium을 끈다
-- (그 방은 기본 모델 Gemini 3.8 Flash로 답한다).
-- app_settings의 'ops:2026-12-22-model-lineup'에 남긴 값으로 되돌리고, 값이 없으면 아무것도 바꾸지 않고 멈춘다.
-- 그 뒤에 이용자나 제작자가 모델을 직접 바꾼 곳은 건드리지 않는다. 두 번 실행해도 결과가 같다.
-- 되돌린 값을 확인한 뒤 DELETE FROM app_settings WHERE key = 'ops:2026-12-22-model-lineup'; 로 지운다(본 SQL을 다시 실행하려면 먼저 지운다).
--
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ── 임시 함수 (이 연결에서만 산다) ──

-- 모델별 권장 출력량(modelConfig.models[].model)의 모델을 옮긴다. 옮길 모델의 항목이 이미 있으면 옛 항목은 뺀다.
CREATE OR REPLACE FUNCTION pg_temp.move_models(models jsonb, moves jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $fn$
  SELECT COALESCE(
    jsonb_agg(
      CASE WHEN moves ? COALESCE(e->>'model', '') THEN jsonb_set(e, '{model}', moves->(e->>'model')) ELSE e END ORDER BY n
    ) FILTER (
      WHERE NOT (
        moves ? COALESCE(e->>'model', '')
        AND models @> jsonb_build_array(jsonb_build_object('model', moves->(e->>'model')))
      )
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements(models) WITH ORDINALITY AS t(e, n)
$fn$;

-- 앱 초안의 원본 표시 (lib/access/studio.ts sourceRevision과 같은 식)
CREATE OR REPLACE FUNCTION pg_temp.character_revision(c characters) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT encode(sha256(convert_to((to_jsonb(c) - ARRAY['updated_at', 'like_count', 'comment_count', 'chat_count', 'review_status',
    'review_note', 'boost_until'])::text, 'UTF8')), 'hex')
$fn$;

CREATE TEMP TABLE _undo ON COMMIT DROP AS
SELECT value AS v, '{"openai-gpt-6-sol": "openai-gpt-61-terra", "gemini-4-hydrogen": "gemini-helium"}'::jsonb AS moves
FROM app_settings WHERE key = 'ops:2026-12-22-model-lineup';

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM _undo) THEN
    RAISE EXCEPTION '되돌릴 값이 없어 멈춘다 (본 SQL을 실행하지 않았거나 기록을 지웠다)';
  END IF;
END
$do$;

-- 권장 모델 · 모델별 권장 출력량을 되돌린다. 지금 값이 옮긴 값 그대로일 때만 바꾼다. was: {recommended, models, mobile}
CREATE OR REPLACE FUNCTION pg_temp.undo_source(s jsonb, was jsonb, moves jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  IF s->>'recommendedModel' = moves->>(was->>'recommended') THEN
    s := jsonb_set(s, '{recommendedModel}', was->'recommended');
  END IF;
  IF jsonb_typeof(was->'models') = 'array' AND s #> '{chatSettings,modelConfig,models}' = pg_temp.move_models(was->'models', moves) THEN
    s := jsonb_set(s, '{chatSettings,modelConfig,models}', was->'models');
  END IF;
  IF s #>> '{_mobile,data,recommendedModel}' = moves->>(was->>'mobile') THEN
    s := jsonb_set(s, '{_mobile,data,recommendedModel}', was->'mobile');
  END IF;
  RETURN s;
END
$fn$;

-- 모델: 실행 전 값으로. 실행 전에 없던 Helium은 끈다
UPDATE ai_models m SET
  enabled = (t.value->>'enabled')::boolean, cost = (t.value->>'cost')::int, list_cost = (t.value->>'list_cost')::int,
  badge = t.value->>'badge', sort_order = (t.value->>'sort_order')::int, updated_at = now()
FROM _undo CROSS JOIN LATERAL jsonb_each(v->'models') t WHERE m.id = t.key;

UPDATE ai_models SET enabled = false, updated_at = now()
FROM _undo WHERE id = 'gemini-helium' AND enabled AND NOT (v->'models' ? 'gemini-helium');

UPDATE chat_rooms r SET model_id = t.value
FROM _undo CROSS JOIN LATERAL jsonb_each_text(v->'rooms') t
WHERE r.id = t.key::uuid AND r.model_id = moves->>t.value;

CREATE TEMP TABLE _changed ON COMMIT DROP AS
SELECT c.id, t.value AS was, pg_temp.character_revision(c) AS revision
FROM _undo CROSS JOIN LATERAL jsonb_each(v->'characters') t JOIN characters c ON c.id = t.key::uuid;

UPDATE characters c SET
  recommended_model = CASE WHEN c.recommended_model = moves->>(was->>'recommended') THEN was->>'recommended' ELSE c.recommended_model END,
  chat_settings = CASE WHEN jsonb_typeof(was->'models') = 'array'
      AND c.chat_settings #> '{modelConfig,models}' = pg_temp.move_models(was->'models', moves)
    THEN jsonb_set(c.chat_settings, '{modelConfig,models}', was->'models') ELSE c.chat_settings END
FROM _undo, _changed WHERE c.id = _changed.id;

UPDATE work_versions w SET source = pg_temp.undo_source(w.source, t.value, moves), digest = t.value->>'digest'
FROM _undo CROSS JOIN LATERAL jsonb_each(v->'versions') t
WHERE w.id = t.key::uuid AND pg_temp.undo_source(w.source, t.value, moves) <> w.source;

UPDATE character_drafts d SET data = pg_temp.undo_source(d.data, t.value, moves)
FROM _undo CROSS JOIN LATERAL jsonb_each(v->'drafts') t
WHERE d.id = t.key::uuid AND pg_temp.undo_source(d.data, t.value, moves) <> d.data;

UPDATE character_drafts d SET data = jsonb_set(d.data, '{_mobile,source}', to_jsonb(pg_temp.character_revision(c)))
FROM characters c JOIN _changed ON _changed.id = c.id
WHERE d.character_id = c.id AND d.data #>> '{_mobile,source}' = _changed.revision;

COMMIT;

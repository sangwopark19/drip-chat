-- 모델 라인업과 판매가를 바꾼다 (2026-12-22): 판매가 인하, Gemini Helium 추가, GPT-6 Sol · Gemini 4 Hydrogen 끄기.
--
--   GPT-6 Luna 10 · GPT-6.1 Terra 35 (그대로)
--   Gemini 3.8 Flash 60 → 50 · Claude Sonnet 5.5 120 → 100 · Gemini 4 Carbon 240 → 200 · Claude Opus 5.5 240 → 200
--   Gemini Helium 70 (새로) · GPT-6 Sol 70, Gemini 4 Hydrogen 150 (끔)
--   내린 네 모델은 모델 목록에 '할인'과 줄 그은 이전 가격을 보여 준다(list_cost). 2027-01-22에 아래 문장으로 표시만 지운다.
--     UPDATE ai_models SET list_cost = NULL, badge = '', updated_at = now() WHERE badge = 'sale' AND id IN
--       ('gemini-3-8-flash', 'claude-sonnet-5-5', 'gemini-4-carbon', 'claude-opus-5-5');
--
-- 순서(중요):
--   1) 가격이 바뀐다는 공지를 먼저 올린다(제작자 정책 '회사의 약속'). 2026-12-22-price-cut-notice.sql을 바로 앞에 실행한다.
--   2) Helium에 생각 수준 minimal을 보내는 코드(lib/ai/venice-options.ts)를 운영에 반영한다.
--   3) 웹에서 AI 전송 동의 검사를 없앤 코드(PR #238)가 운영에 있는지 확인한다. 없으면 운영 MOBILE_AI_POLICY의
--      recipients.chat_memory에 없는 모델을 웹에서도 막으므로, 이 SQL을 먼저 실행하면 Helium 대화가 모두 실패한다.
--      앱 대화는 그 설정의 chat 모델만 쓰므로 Helium을 넣지 않아도 된다.
--   4) 이 SQL을 실행한다.
--
-- 하는 일:
--   1) 지금 값이 예상과 다르면(다른 작업이 가격을 바꿨으면) 아무것도 바꾸지 않고 멈춘다.
--   2) 되돌리기에 쓸 값을 app_settings의 'ops:2026-12-22-model-lineup'에 남긴다(앱은 모르는 키를 읽지 않는다).
--   3) 모델 가격·노출·순서를 바꾼다.
--   4) 끄는 모델을 고른 곳을 잇는다: Sol → Terra, Hydrogen → Helium. 둘 다 답변당 크라운이 내려간다(70 → 35, 150 → 70).
--      대화방, 제작자 권장 모델, 모델별 권장 출력량, 앱 승인본(work_versions의 승인·대기 판), 작성 중인 초안을 함께 바꾼다.
--      승인본의 digest와 앱 초안의 원본 표시는 권장 모델까지 넣어 계산한 값이라 같이 맞춘다. 맞추지 않으면 앱에서 소개를 고치거나
--      대기 중인 판을 승인할 때 '원본이 바뀜'으로 막힌다. 목록 순서와 업데이트 표시가 바뀌지 않게 updated_at은 건드리지 않는다.
--      지난 메시지·원가 기록·평가의 모델 ID와 지난 판은 기록이라 그대로 둔다.
--
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-22-model-lineup-pricing.sql   (두 번 실행해도 결과가 같다)
-- 실행 전 확인(결과를 남겨 둔다):
--   SELECT id, enabled, is_default, cost, list_cost, badge, max_output_tokens, sort_order FROM ai_models ORDER BY enabled DESC, sort_order;
--   SELECT model_id, count(*) FROM chat_rooms WHERE model_id IN ('openai-gpt-6-sol', 'gemini-4-hydrogen') GROUP BY 1;
--   SELECT recommended_model, count(*) FROM characters WHERE recommended_model IN ('openai-gpt-6-sol', 'gemini-4-hydrogen') GROUP BY 1;
-- 실행 뒤 확인:
--   첫 쿼리에서 켜진 모델 7개가 위 가격이고 순서가 0~6이다. 나머지 두 쿼리는 0행이다.
--   Helium · Flash · Carbon으로 한 번씩 대화해 답변이 비지 않는지 본다. /admin/costs '단가 동기화'를 한 번 누른다.
-- 되돌리기: scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql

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

-- 권장 모델 · 모델별 권장 출력량을 담은 JSON(승인본, 초안)을 옮긴다.
CREATE OR REPLACE FUNCTION pg_temp.move_source(s jsonb, moves jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  IF moves ? COALESCE(s->>'recommendedModel', '') THEN
    s := jsonb_set(s, '{recommendedModel}', moves->(s->>'recommendedModel'));
  END IF;
  IF jsonb_typeof(s #> '{chatSettings,modelConfig,models}') = 'array' THEN
    s := jsonb_set(s, '{chatSettings,modelConfig,models}', pg_temp.move_models(s #> '{chatSettings,modelConfig,models}', moves));
  END IF;
  IF moves ? COALESCE(s #>> '{_mobile,data,recommendedModel}', '') THEN
    s := jsonb_set(s, '{_mobile,data,recommendedModel}', moves->(s #>> '{_mobile,data,recommendedModel}'));
  END IF;
  RETURN s;
END
$fn$;

-- JavaScript JSON.stringify와 같은 글자(공백 없음)를 만든다.
CREATE OR REPLACE FUNCTION pg_temp.js_json(j jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $fn$
BEGIN
  IF jsonb_typeof(j) = 'object' THEN
    RETURN '{' || COALESCE((
      SELECT string_agg(to_json(t.key)::text || ':' || pg_temp.js_json(t.value), ',' ORDER BY t.n)
      FROM jsonb_each(j) WITH ORDINALITY AS t(key, value, n)
    ), '') || '}';
  ELSIF jsonb_typeof(j) = 'array' THEN
    RETURN '[' || COALESCE((
      SELECT string_agg(pg_temp.js_json(t.value), ',' ORDER BY t.n) FROM jsonb_array_elements(j) WITH ORDINALITY AS t(value, n)
    ), '') || ']';
  END IF;
  RETURN j::text;
END
$fn$;

-- 승인본의 digest (lib/access/works.ts currentSource와 같은 키 순서)
CREATE OR REPLACE FUNCTION pg_temp.source_digest(s jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT encode(sha256(convert_to('{' || string_agg(to_json(k)::text || ':' || pg_temp.js_json(s->k), ',' ORDER BY n) || '}', 'UTF8')), 'hex')
  FROM unnest(ARRAY['name', 'description', 'tagline', 'creatorId', 'systemPrompt', 'systemTemplate', 'details', 'aiSummary', 'keywordBooks',
    'cast', 'chatSettings', 'recommendedModel', 'pairing', 'worldId', 'scenarios', 'images', 'coverImage', 'nonCommercial', 'world', 'tags'])
    WITH ORDINALITY AS t(k, n)
  WHERE s ? k
$fn$;

-- 앱 초안의 원본 표시 (lib/access/studio.ts sourceRevision과 같은 식)
CREATE OR REPLACE FUNCTION pg_temp.character_revision(c characters) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT encode(sha256(convert_to((to_jsonb(c) - ARRAY['updated_at', 'like_count', 'comment_count', 'chat_count', 'review_status',
    'review_note', 'boost_until'])::text, 'UTF8')), 'hex')
$fn$;

CREATE TEMP TABLE _moves ON COMMIT DROP AS
SELECT '{"openai-gpt-6-sol": "openai-gpt-61-terra", "gemini-4-hydrogen": "gemini-helium"}'::jsonb AS moves;

CREATE TEMP TABLE _prices (id text PRIMARY KEY, before int, after int, sort_order int) ON COMMIT DROP;
INSERT INTO _prices VALUES
  ('openai-gpt-6-luna', 10, 10, 0),
  ('openai-gpt-61-terra', 35, 35, 1),
  ('gemini-3-8-flash', 60, 50, 2),
  ('gemini-helium', 70, 70, 3),
  ('claude-sonnet-5-5', 120, 100, 4),
  ('gemini-4-carbon', 240, 200, 5),
  ('claude-opus-5-5', 240, 200, 6),
  ('openai-gpt-6-sol', 70, 70, 7),
  ('gemini-4-hydrogen', 150, 150, 8);

-- ── 1) 사전 확인 ──
DO $do$
DECLARE bad text;
BEGIN
  SELECT string_agg(p.id || '=' || COALESCE(m.cost::text, '없음'), ', ') INTO bad
  FROM _prices p LEFT JOIN ai_models m ON m.id = p.id
  WHERE (m.id IS NULL AND p.id <> 'gemini-helium') OR (m.id <> 'gemini-helium' AND m.cost NOT IN (p.before, p.after));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION '모델 가격이 예상과 달라 멈춘다: %', bad;
  END IF;
  SELECT string_agg(id, ', ') INTO bad FROM ai_models WHERE enabled AND id NOT IN (SELECT id FROM _prices);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION '목록에 없는 모델이 켜져 있어 멈춘다: %', bad;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ai_models WHERE id = 'gemini-3-8-flash' AND enabled AND is_default) THEN
    RAISE EXCEPTION '기본 모델이 Gemini 3.8 Flash가 아니라 멈춘다';
  END IF;
END
$do$;

-- ── 2) 되돌리기에 쓸 값 (이미 있으면 처음 값을 지키고 새로 옮길 것만 더한다) ──
WITH snap AS (
  SELECT jsonb_build_object(
    'models', (SELECT jsonb_object_agg(m.id, jsonb_build_object('enabled', m.enabled, 'cost', m.cost, 'list_cost', m.list_cost,
        'badge', m.badge, 'sort_order', m.sort_order)) FROM ai_models m JOIN _prices p ON p.id = m.id),
    'rooms', (SELECT COALESCE(jsonb_object_agg(id, model_id), '{}') FROM chat_rooms WHERE moves ? model_id),
    'characters', (SELECT COALESCE(jsonb_object_agg(id, jsonb_build_object('recommended', recommended_model,
        'models', chat_settings #> '{modelConfig,models}')), '{}') FROM characters
      WHERE moves ? recommended_model OR EXISTS (SELECT 1 FROM jsonb_path_query(chat_settings, '$.modelConfig.models[*].model') q
        WHERE moves ? (q #>> '{}'))),
    'versions', (SELECT COALESCE(jsonb_object_agg(id, jsonb_build_object('recommended', source->'recommendedModel',
        'models', source #> '{chatSettings,modelConfig,models}', 'digest', digest)), '{}') FROM work_versions
      WHERE (active OR state = 'pending') AND pg_temp.move_source(source, moves) <> source),
    'drafts', (SELECT COALESCE(jsonb_object_agg(id, jsonb_build_object('recommended', data->'recommendedModel',
        'models', data #> '{chatSettings,modelConfig,models}', 'mobile', data #> '{_mobile,data,recommendedModel}')), '{}')
      FROM character_drafts WHERE pg_temp.move_source(data, moves) <> data)
  ) AS v
  FROM _moves
)
INSERT INTO app_settings AS s (key, value) SELECT 'ops:2026-12-22-model-lineup', v FROM snap
ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object(
  'models', s.value->'models',
  'rooms', (excluded.value->'rooms') || (s.value->'rooms'),
  'characters', (excluded.value->'characters') || (s.value->'characters'),
  'versions', (excluded.value->'versions') || (s.value->'versions'),
  'drafts', (excluded.value->'drafts') || (s.value->'drafts')
);

-- ── 3) 모델 (Helium: Venice 모델 정보 2026-12-22 컨텍스트 1,000,000 · 최대 출력 65,536 · 추론 지원) ──
INSERT INTO ai_models (id, name, description, tier, cost, enabled, is_default, supports_reasoning, context_tokens, max_output_tokens, badge, list_cost, sort_order)
VALUES ('gemini-helium', 'Gemini Helium', '묘사와 전개가 풍부한 새 Gemini', 'premium', 70, true, false, true, 1000000, 65536, 'new', NULL, 3)
ON CONFLICT (id) DO UPDATE SET
  name = excluded.name, description = excluded.description, tier = excluded.tier, cost = excluded.cost, enabled = true,
  supports_reasoning = true, context_tokens = excluded.context_tokens, max_output_tokens = excluded.max_output_tokens,
  badge = excluded.badge, list_cost = excluded.list_cost, updated_at = now();

UPDATE ai_models m SET
  cost = v.after, sort_order = v.sort_order, list_cost = v.list_cost, enabled = v.enabled, badge = v.badge, updated_at = now()
FROM (
  SELECT p.id, p.after, p.sort_order, NOT (moves ? p.id) AS enabled,
    CASE WHEN p.after < p.before THEN p.before END AS list_cost,
    CASE WHEN p.id = 'gemini-helium' THEN 'new' WHEN p.after < p.before THEN 'sale' ELSE '' END AS badge
  FROM _prices p, _moves
) v
WHERE m.id = v.id AND (m.cost, m.sort_order, m.enabled, m.badge, m.list_cost) IS DISTINCT FROM
  (v.after, v.sort_order, v.enabled, v.badge, v.list_cost);

-- 잇는 모델의 답변당 크라운이 오르면 멈춘다
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM _moves, jsonb_each_text(moves) t JOIN ai_models o ON o.id = t.key JOIN ai_models n ON n.id = t.value
             WHERE n.cost > o.cost OR NOT n.enabled) THEN
    RAISE EXCEPTION '옮길 모델이 더 비싸거나 꺼져 있어 멈춘다';
  END IF;
END
$do$;

-- ── 4) 끄는 모델을 고른 곳 잇기 (updated_at은 그대로) ──
UPDATE chat_rooms SET model_id = moves->>model_id FROM _moves WHERE moves ? model_id;

-- 앱 초안의 원본 표시를 맞추려고 캐릭터를 바꾸기 전 값을 적어 둔다
CREATE TEMP TABLE _changed ON COMMIT DROP AS
SELECT c.id, pg_temp.character_revision(c) AS revision FROM characters c, _moves
WHERE moves ? c.recommended_model
   OR EXISTS (SELECT 1 FROM jsonb_path_query(c.chat_settings, '$.modelConfig.models[*].model') q WHERE moves ? (q #>> '{}'));

UPDATE characters c SET
  recommended_model = COALESCE(moves->>c.recommended_model, c.recommended_model),
  chat_settings = CASE WHEN jsonb_typeof(c.chat_settings #> '{modelConfig,models}') = 'array'
    THEN jsonb_set(c.chat_settings, '{modelConfig,models}', pg_temp.move_models(c.chat_settings #> '{modelConfig,models}', moves))
    ELSE c.chat_settings END
FROM _moves, _changed WHERE c.id = _changed.id;

-- digest는 옛 값이 계산과 맞을 때만 새로 적는다
UPDATE work_versions v SET
  source = pg_temp.move_source(v.source, moves),
  digest = CASE WHEN v.digest = pg_temp.source_digest(v.source) THEN pg_temp.source_digest(pg_temp.move_source(v.source, moves)) ELSE v.digest END
FROM _moves WHERE (v.active OR v.state = 'pending') AND pg_temp.move_source(v.source, moves) <> v.source;

UPDATE character_drafts SET data = pg_temp.move_source(data, moves) FROM _moves WHERE pg_temp.move_source(data, moves) <> data;

UPDATE character_drafts d SET data = jsonb_set(d.data, '{_mobile,source}', to_jsonb(pg_temp.character_revision(c)))
FROM characters c JOIN _changed ON _changed.id = c.id
WHERE d.character_id = c.id AND d.data #>> '{_mobile,source}' = _changed.revision;

COMMIT;

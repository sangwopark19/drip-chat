-- Gemini 4 Carbon·Hydrogen을 켜고 Gemini 4 Argon을 끈다 (2026-12-07 사용자 결정: Carbon 240크라운 · Hydrogen 150크라운).
-- 배경: Google이 2026-12-15에 Gemini 4 Argon을 끝내고 Carbon으로 잇는다. Venice의 Argon 단가는 12-01에 2배($5/$0.25/$25, 100만 토큰당
--   입력/캐시/출력)가 됐고 Carbon도 같은 단가다. Argon을 240으로 올리는 scripts/ops/2026-12-01-argon-price.sql은 실행하지 않았고,
--   이 SQL이 그 일을 대신한다(Argon은 끄면서 240·할인 표시 없음으로 맞춘다).
--
-- 순서(중요): 생각 수준 low를 보내는 코드(lib/ai/venice-options.ts의 THINKING_ALWAYS_ON에 gemini-4-*가 든 배포)가 운영에 반영된 뒤에
--   실행한다. 그 전 코드는 두 모델에 '생각 끄기'를 보내는데, 그 설정에서는 Carbon 12회 중 4회·Hydrogen 4회 모두 출력 상한을 추론에
--   다 쓰고 빈 답변이었다. 기한은 2026-12-14(Argon 종료 전날)이다. 코드만 반영하고 이 SQL을 미뤄도 Argon 대화는 그대로 돈다.
--
-- 가격 근거(2026-12-07 실측, scripts/reply-probe.ts 합성 대화 · 생각 수준 low · 출력량 1x 각 16회, 상세는 docs/ARCHITECTURE.md '채팅 엔진'):
-- - Gemini 4 Carbon: Venice $5/$0.25/$25. 숨은 추론 0, 출력 평균 1,202토큰(본문 1,944자), 36.6초. 회당 원가 72.0원으로 Argon(72.1원)과
--   같다(긴 대화 입력 12,000토큰 · 캐시 적중 68% 가정, 1크라운 순매출 0.87원 · 1,404원/달러). 240크라운이면 이익률 66%
--   (같은 묶음에서 잰 Carbon 캐시 적중 37%로 잡으면 54%).
-- - Gemini 4 Hydrogen: Venice $1.875/$0.09375/$9.375. low에도 생각해 추론이 평균 2,284토큰(465~3,693) 붙는다(reasoning_tokens로 보고).
--   출력 평균 3,284토큰(본문 1,631자), 22.2초. 회당 원가 54.4원, 150크라운이면 이익률 58%(100이면 37%).
--   추론 여유분 6,000토큰을 출력 상한에 더 연다(lib/ai/reply-budget.ts). 그래서 max_output_tokens는 Venice 값(65,536)이어야 한다.
-- - 두 모델 모두 생각 '보통·깊음'은 고를 수 없다(lib/model-output.ts THINKING_UNCONTROLLED: 보통에서 Carbon 추론 162~8,997토큰, Hydrogen 평균 5,439).
--
-- 하는 일:
--   1) Carbon·Hydrogen 행을 넣는다(있으면 값을 맞춘다). 둘 다 프리미엄 · NEW 표시.
--   2) Argon을 끈다(240 · 할인 표시 없음).
--   3) Argon을 고른 대화방, 제작자 권장 모델, 모델별 권장 출력량의 Argon 항목을 Carbon으로 잇는다. 그대로 두면 꺼진 모델이라 다음 답변부터
--      기본 모델(Gemini 3.8 Flash)로 답한다(resolveModel). 옮긴 대화방은 메시지당 120 → 240크라운이 된다(Argon 정가로 안내해 온 값).
--      목록 순서·업데이트 표시가 바뀌지 않게 updated_at은 건드리지 않는다. 임시 저장 초안(character_drafts)은 그대로 둔다:
--      열면 권장 모델 칸이 기본 모델로 채워지고 제작자가 다시 고른다. 지난 메시지·원가 기록의 모델 ID도 그대로 둔다.
--   4) 표시 순서를 가격 낮은 순으로 다시 매긴다.
--
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-07-gemini-4-carbon-hydrogen.sql   (두 번 실행해도 결과가 같다)
-- 실행 전 확인(결과를 남겨 둔다. 되돌릴 때 이 id들이 필요하다):
--   SELECT id, enabled, is_default, cost, list_cost, badge, max_output_tokens, sort_order FROM ai_models ORDER BY enabled DESC, sort_order;
--   SELECT id FROM chat_rooms WHERE model_id = 'gemini-4-argon';
--   SELECT id FROM characters WHERE recommended_model = 'gemini-4-argon';
--   SELECT id, chat_settings->'modelConfig' FROM characters WHERE chat_settings->'modelConfig'->'models' @> '[{"model":"gemini-4-argon"}]';
-- 실행 뒤 확인:
--   위 첫 쿼리에서 Carbon·Hydrogen이 enabled = true(240·150, max_output_tokens 65536), Argon이 enabled = false.
--   나머지 세 쿼리는 0행. /admin/costs '단가 동기화'를 한 번 눌러 새 모델 단가를 받는다(원가는 Venice 청구액으로 적히므로 없어도 기록은 된다).
--   Carbon·Hydrogen으로 한 번씩 대화해 답변이 비지 않는지 본다.
-- 되돌리기(2026-12-15 전까지만 뜻이 있다):
--   UPDATE ai_models SET enabled = false, updated_at = now() WHERE id IN ('gemini-4-carbon', 'gemini-4-hydrogen');
--   UPDATE ai_models SET enabled = true, cost = 120, list_cost = 240, badge = 'sale', updated_at = now() WHERE id = 'gemini-4-argon';
--   UPDATE chat_rooms SET model_id = 'gemini-4-argon' WHERE id IN (<실행 전 확인의 대화방 id>);
--   UPDATE characters SET recommended_model = 'gemini-4-argon' WHERE id IN (<실행 전 확인의 캐릭터 id>);
--   모델별 권장 출력량은 실행 전 확인에서 남긴 modelConfig로 되돌린다. sort_order는 Argon 4 · Sonnet 5 · Opus 6이었다.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1) 새 모델 (Venice 모델 정보 2026-12-07: 컨텍스트 1,000,000 · 최대 출력 65,536 · 추론 지원)
INSERT INTO ai_models (id, name, description, tier, cost, enabled, is_default, supports_reasoning, context_tokens, max_output_tokens, badge, list_cost, sort_order)
VALUES
  ('gemini-4-carbon', 'Gemini 4 Carbon', '긴 맥락을 놓치지 않는 최신 Gemini', 'premium', 240, true, false, true, 1000000, 65536, 'new', NULL, 6),
  ('gemini-4-hydrogen', 'Gemini 4 Hydrogen', '응답이 빠른 Gemini 4', 'premium', 150, true, false, true, 1000000, 65536, 'new', NULL, 5)
ON CONFLICT (id) DO UPDATE SET
  name = excluded.name, description = excluded.description, tier = excluded.tier, cost = excluded.cost, enabled = true,
  supports_reasoning = true, context_tokens = excluded.context_tokens, max_output_tokens = excluded.max_output_tokens,
  badge = excluded.badge, list_cost = excluded.list_cost, updated_at = now();

-- 2) Argon을 끈다 (정가 240 · 할인 표시 없음)
UPDATE ai_models SET enabled = false, cost = 240, list_cost = NULL, badge = '', updated_at = now()
WHERE id = 'gemini-4-argon' AND (enabled OR cost <> 240 OR list_cost IS NOT NULL OR badge <> '');

-- 3) Argon을 고른 대화방 · 제작자 권장 모델 · 모델별 권장 출력량을 Carbon으로 잇는다 (updated_at은 그대로)
UPDATE chat_rooms SET model_id = 'gemini-4-carbon' WHERE model_id = 'gemini-4-argon';

UPDATE characters SET recommended_model = 'gemini-4-carbon' WHERE recommended_model = 'gemini-4-argon';

-- 모델별 권장 출력량(chat_settings.modelConfig.models[].model): Argon 항목의 모델만 Carbon으로 바꾸고 순서·값은 둔다.
-- Carbon 항목이 이미 있으면 Argon 항목은 뺀다(같은 모델이 두 번 들어가지 않게).
UPDATE characters AS c
SET chat_settings = jsonb_set(
  c.chat_settings,
  '{modelConfig,models}',
  (
    SELECT COALESCE(
      jsonb_agg(CASE WHEN e->>'model' = 'gemini-4-argon' THEN jsonb_set(e, '{model}', '"gemini-4-carbon"') ELSE e END ORDER BY ord),
      '[]'::jsonb
    )
    FROM jsonb_array_elements(c.chat_settings->'modelConfig'->'models') WITH ORDINALITY AS t(e, ord)
    WHERE NOT (e->>'model' = 'gemini-4-argon' AND c.chat_settings->'modelConfig'->'models' @> '[{"model":"gemini-4-carbon"}]')
  )
)
WHERE c.chat_settings->'modelConfig'->'models' @> '[{"model":"gemini-4-argon"}]';

-- 4) 표시 순서: 가격 낮은 순
UPDATE ai_models AS m SET sort_order = v.sort_order, updated_at = now()
FROM (VALUES
  ('openai-gpt-6-luna', 0),
  ('openai-gpt-61-terra', 1),
  ('gemini-3-8-flash', 2),
  ('openai-gpt-6-sol', 3),
  ('claude-sonnet-5-5', 4),
  ('gemini-4-hydrogen', 5),
  ('gemini-4-carbon', 6),
  ('claude-opus-5-5', 7)
) AS v(id, sort_order)
WHERE m.id = v.id AND m.sort_order <> v.sort_order;

COMMIT;

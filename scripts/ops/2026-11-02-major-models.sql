-- 메이저 모델만 남기고 무료 채팅을 없앤다 (정책안 v2.8, 2026-11-02 사용자 결정, docs/benefit-creator-policy.md).
-- 켜는 모델: Gemini 3.8 Flash(기본) · GPT-6 Luna · GPT-6.1 Terra · GPT-6 Sol · Gemini 4 Argon · Claude Sonnet 5.5 · Claude Opus 5.5.
-- 끄는 모델: DeepSeek V4 Flash(무료 기본) · GLM 5.3 Flash · Claude Haiku 5.5 · Qwen 3.7 Plus · Kimi K2.6 · DeepSeek V4 Pro · GLM 5.2 ·
--   Gemini 3.1 Pro · Abliterated Large V2(성인 전용). DeepSeek V4 Flash 행은 지우지 않는다: 요약·추천 답변·채팅 테스트가 내부 보조 모델로 쓴다
--   (lib/ai/provider.ts utilityModelId, lib/ai/models.ts findUtilityChatModel).
-- 꺼진 모델을 고른 대화방은 다음 답변부터 기본 모델(Gemini 3.8 Flash, 60드립)로 답한다(resolveModel). 성인 전용 장면 이미지 모델 설정도 비운다.
--
-- 새 모델 가격(2026-11-02 실측, scripts/reply-probe.ts 합성 대화 · 출력량 1x·2x · 결과는 PR 본문):
-- - Gemini 4 Argon: Venice $2.5/$0.125/$12.5(100만 토큰당 입력/캐시/출력), Google이 2026-12-01부터 2배. 1x 본문 중앙값 2,151자·출력 1,298토큰,
--   숨은 추론 0, 회당 원가 37.7원(12-01 뒤 75.4원). 지금 120드립(정가 240 할인 표시), 12-01에 scripts/ops/2026-12-01-argon-price.sql로 240드립.
--   이익률 64%로 Flash(61%)와 같은 구간이다.
-- - GPT-6.1 Terra: Venice $1/$0.05/$5로 GPT-6 Sol($2/$0.2/$10)의 절반. 1x 본문 2,128자(Sol 1,662자)인데 회당 원가 11.7원(Sol 20.7원)이라
--   Sol 70의 절반인 35드립, 이익률 62%.
-- - 회당 원가는 1x 실측 출력 + 긴 대화 입력 12,000토큰(캐시 적중 Flash 35%·Argon 68%·GPT 92%) 기준, 상세는 docs/ARCHITECTURE.md '채팅 엔진'.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-02-major-models.sql   (두 번 실행해도 결과가 같다)
-- 확인: SELECT id, enabled, is_default, cost, list_cost, badge FROM ai_models ORDER BY enabled DESC, sort_order;
-- 되돌리기: 끈 모델을 enabled = true로, deepseek-v4-flash를 is_default = true로(그 전에 gemini-3-8-flash의 is_default를 false로).

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1) 새 모델 (Venice 모델 정보 2026-11-02: 컨텍스트·최대 출력·추론 지원)
INSERT INTO ai_models (id, name, description, tier, cost, enabled, is_default, supports_reasoning, context_tokens, max_output_tokens, badge, list_cost, sort_order)
VALUES
  ('gemini-4-argon', 'Gemini 4 Argon', '긴 맥락을 놓치지 않는 최신 Gemini', 'premium', 120, true, false, true, 1000000, 65536, 'sale', 240, 4),
  ('openai-gpt-61-terra', 'GPT-6.1 Terra', '가볍고 자연스러운 문장', 'standard', 35, true, false, true, 1050000, 128000, '', NULL, 2)
ON CONFLICT (id) DO UPDATE SET
  tier = excluded.tier, cost = excluded.cost, enabled = true, badge = excluded.badge, list_cost = excluded.list_cost, updated_at = now();

-- 2) 기본 모델을 Gemini 3.8 Flash로 (기본 모델은 하나만)
UPDATE ai_models SET is_default = false, updated_at = now() WHERE is_default AND id <> 'gemini-3-8-flash';
UPDATE ai_models SET is_default = true, enabled = true, updated_at = now() WHERE id = 'gemini-3-8-flash';

-- 3) 메이저 모델이 아닌 대화 모델은 모두 끈다
UPDATE ai_models SET enabled = false, updated_at = now()
WHERE id NOT IN ('gemini-3-8-flash', 'openai-gpt-6-luna', 'openai-gpt-61-terra', 'openai-gpt-6-sol', 'gemini-4-argon', 'claude-sonnet-5-5', 'claude-opus-5-5')
  AND enabled;

-- 4) 표시 순서: 가격 낮은 순, 할인 중인 Argon은 Sol 다음
UPDATE ai_models AS m SET sort_order = v.sort_order, updated_at = now()
FROM (VALUES
  ('openai-gpt-6-luna', 0),
  ('openai-gpt-61-terra', 1),
  ('gemini-3-8-flash', 2),
  ('openai-gpt-6-sol', 3),
  ('gemini-4-argon', 4),
  ('claude-sonnet-5-5', 5),
  ('claude-opus-5-5', 6)
) AS v(id, sort_order)
WHERE m.id = v.id;

-- 5) 성인 전용 장면 이미지 모델(노골적 수위에서만 쓰는 qwen-image-3)을 쓰지 않는다
INSERT INTO app_settings (key, value) VALUES ('chatAdultImageModel', '""')
ON CONFLICT (key) DO UPDATE SET value = '""', updated_at = now();

COMMIT;

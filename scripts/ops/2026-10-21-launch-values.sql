-- Drip Chat 출시 조건 운영 값 (새 코드 배포 직후 실행, 한 트랜잭션)
-- 1) 무료 기본 모델 DeepSeek V4 Flash, GLM 5.3 Flash 끄기  2) 대화 모델 출시 가격  3) 이미지 가격 인상(PR #10)  4) 시드 배너·공지의 옛 지급액 문구
-- 룰렛·연속 출석 보너스는 운영 설정 행이 없으면 코드 기본값(꺼짐)이라 따로 넣지 않는다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-10-21-launch-values.sql   (두 번 실행해도 결과가 같다)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 새 코드(0006까지 적용)와 DeepSeek V4 Flash 행이 있어야 한다.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash = 'a98cab466aa56777dd69cb8486d2f8f8e2f2e503cb9ba0e5b00a705820eca292') THEN
    RAISE EXCEPTION '0006_room_inline_images가 아직 적용되지 않았어요';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ai_models WHERE id = 'deepseek-v4-flash') THEN
    RAISE EXCEPTION 'ai_models에 deepseek-v4-flash 행이 없어요 (관리자 화면이나 models:sync --add-missing으로 먼저 추가)';
  END IF;
END $$;

-- 1) 무료 기본 모델
UPDATE ai_models SET is_default = false, updated_at = now() WHERE is_default AND id <> 'deepseek-v4-flash';
UPDATE ai_models SET is_default = true, enabled = true, cost = 0, tier = 'free', updated_at = now() WHERE id = 'deepseek-v4-flash';
UPDATE ai_models SET enabled = false, updated_at = now() WHERE id = 'z-ai-glm-5-3-flash';

-- 2) 대화 모델 출시 가격 (경량 10드립 모델은 그대로). 할인 표시(sale·list_cost)는 정가가 새 가격 이하가 되면 지운다.
UPDATE ai_models AS m
SET cost = v.cost,
    list_cost = CASE WHEN m.list_cost IS NOT NULL AND m.list_cost <= v.cost THEN NULL ELSE m.list_cost END,
    badge = CASE WHEN m.badge = 'sale' AND (m.list_cost IS NULL OR m.list_cost <= v.cost) THEN '' ELSE m.badge END,
    updated_at = now()
FROM (VALUES
  ('gemini-3-8-flash', 60),
  ('kimi-k2-6', 30),
  ('deepseek-v4-pro', 50),
  ('zai-org-glm-5-2', 50),
  ('openai-gpt-6-sol', 70),
  ('gemini-3-1-pro-preview', 80),
  ('claude-sonnet-5-5', 120),
  ('claude-opus-5-5', 240),
  ('abliteration-abliterated-model-large-v2', 100)
) AS v(id, cost)
WHERE m.id = v.id;

-- 3) 이미지 가격 (장당 매출총이익률 약 50%, PR #10 prod-image-billing/apply-prices.sql과 같음)
UPDATE image_models SET cost = 35, updated_at = now() WHERE id IN ('z-image-turbo', 'wai-Illustrious', 'lustify-v8');
UPDATE image_models SET cost = 65, updated_at = now() WHERE id = 'qwen-image-2-1-turbo';
UPDATE image_models SET cost = 95, updated_at = now() WHERE id IN ('grok-imagine-image', 'flux-2-pro');
UPDATE image_models SET cost = 160, updated_at = now() WHERE id = 'seedream-v5-lite';
UPDATE image_models SET cost = 310, updated_at = now() WHERE id = 'nano-banana-2';
UPDATE image_models SET cost = 130, updated_at = now() WHERE id = 'qwen-image-3';
INSERT INTO app_settings ("key", "value", "updated_at") VALUES ('chatImageEditCost', '230'::jsonb, now())
ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value", "updated_at" = now();

-- 4) 시드 배너·공지 문구 (가입 1,000·출석 하루 100드립, 룰렛·연속 출석 보너스는 꺼짐)
UPDATE banners SET title = '가입하면 1,000드립 즉시 지급', subtitle = '매일 출석하면 100드립을 더 받아 가세요'
WHERE title = '가입하면 3,000드립 즉시 지급';
UPDATE banners SET title = '매일 출석하고 드립 받기', subtitle = '매일 출석하면 100드립, 받은 날부터 7일 동안 쓸 수 있어요', tags = '["#출석"]'::jsonb
WHERE title = '출석하고 룰렛까지 돌려 보세요';
UPDATE notices
SET title = '매일 출석하고 보너스 드립 받기',
    body = E'매일 출석 체크를 하면 100드립을 드려요.\n출석 플러스 이용권이 있으면 출석할 때마다 1,500드립이 추가로 쌓여요.\n\n출석 보상으로 받은 드립은 받은 날부터 7일 동안 쓸 수 있어요.',
    updated_at = now()
WHERE title = '매일 출석하고 연속 출석 보너스 받기';

COMMIT;

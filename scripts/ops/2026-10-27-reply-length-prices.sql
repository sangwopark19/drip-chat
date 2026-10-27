-- Drip Chat 답변 길이 재설계 뒤 대화 모델 가격 (새 코드 배포 직후 실행, 한 트랜잭션)
-- 답변 길이를 글자 수로 바꾸며 기본 '보통'(약 1,500자)의 긴 대화 이익률이 40% 이상이 되게 Kimi·Qwen을 올린다(2026-10-27 결정, 근거는 PR 본문).
-- 나머지 유료 모델(Flash 60·GPT-6 Sol 70·Sonnet 120·Opus 240·GLM 5.2 50드립)은 지금 가격으로도 40%를 넘는다.
-- Gemini 3.1 Pro는 가장 낮은 생각 수준에서도 추론이 답변마다 최대 6,500토큰 나와 250드립이 돼야 해서 끈다.
-- 꺼진 모델을 고른 방은 다음 답변부터 기본 모델(무료 DeepSeek V4 Flash)로 답한다(resolveModel).
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-10-27-reply-length-prices.sql   (두 번 실행해도 결과가 같다)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 할인 표시(sale·list_cost)는 정가가 새 가격 이하가 되면 지운다.
UPDATE ai_models AS m
SET cost = v.cost,
    list_cost = CASE WHEN m.list_cost IS NOT NULL AND m.list_cost <= v.cost THEN NULL ELSE m.list_cost END,
    badge = CASE WHEN m.badge = 'sale' AND (m.list_cost IS NULL OR m.list_cost <= v.cost) THEN '' ELSE m.badge END,
    updated_at = now()
FROM (VALUES
  ('kimi-k2-6', 40),
  ('qwen-3-7-plus', 15)
) AS v(id, cost)
WHERE m.id = v.id;

-- 기본 모델이면 끄지 않는다.
UPDATE ai_models SET enabled = false, updated_at = now() WHERE id = 'gemini-3-1-pro-preview' AND NOT is_default;

COMMIT;

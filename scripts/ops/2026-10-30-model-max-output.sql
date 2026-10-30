-- 대화 모델의 최대 출력(ai_models.max_output_tokens)을 Venice 모델 정보(model_spec.maxCompletionTokens, 2026-10-30 조회)로 맞춘다.
-- 운영 DB는 모델을 시드로 넣은 뒤 Venice 동기화(/admin/models·pnpm models:sync)를 한 적이 없어 모두 스키마 기본값 4096이었다.
-- 채팅 출력 상한(lib/ai/reply-budget.ts replyMaxTokens)은 이 값을 넘지 않으므로, 4096이면 출력량 3x·4x와 생각 보통·깊음의 상한이 잘린다
-- (예: Gemini 3.8 Flash 4x 5,300토큰, 그 밖 모델 3x 4,600·4x 6,100토큰, 생각 깊음 +4,000토큰).
-- 기본값 4096인 행만 바꾼다(관리자 동기화로 이미 바뀐 값은 두고, 두 번 실행해도 결과가 같다). 되돌리기: 같은 id를 4096으로.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-10-30-model-max-output.sql
-- 확인: SELECT id, enabled, max_output_tokens FROM ai_models ORDER BY sort_order;

UPDATE ai_models AS m SET max_output_tokens = v.max_output
FROM (VALUES
  ('deepseek-v4-flash', 32768),
  ('z-ai-glm-5-3-flash', 131072),
  ('claude-haiku-5-5', 128000),
  ('openai-gpt-6-luna', 128000),
  ('qwen-3-7-plus', 65536),
  ('gemini-3-8-flash', 65536),
  ('kimi-k2-6', 65536),
  ('deepseek-v4-pro', 32768),
  ('zai-org-glm-5-2', 131072),
  ('claude-sonnet-5-5', 128000),
  ('gemini-3-1-pro-preview', 32768),
  ('openai-gpt-6-sol', 128000),
  ('claude-opus-5-5', 128000),
  ('abliteration-abliterated-model-large-v2', 32768)
) AS v(id, max_output)
WHERE m.id = v.id AND m.max_output_tokens = 4096;

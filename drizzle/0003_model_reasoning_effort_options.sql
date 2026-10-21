-- PR #6(0003_ai_usage)과 번호가 겹쳐 병합 때 다시 만들 수 있다. 이미 적용된 DB에 다시 돌아도 안전하게 IF NOT EXISTS를 쓴다.
ALTER TABLE "ai_models" ADD COLUMN IF NOT EXISTS "reasoning_effort_options" jsonb;

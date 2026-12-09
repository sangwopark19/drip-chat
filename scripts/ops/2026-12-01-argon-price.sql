-- 2026-12-07: 실행하지 않았다. Argon을 끄고 Carbon으로 잇는 scripts/ops/2026-12-07-gemini-4-carbon-hydrogen.sql이 이 값(240 · 할인 표시 없음)까지 맞춘다.
--   그 SQL을 실행하기 전에 Argon 값만 먼저 올릴 때에만 이 파일을 쓴다.
-- Gemini 4 Argon 할인 종료: 2026-12-01(KST) 0시 이후 실행한다. Google이 이날부터 Argon 단가를 2배로 올린다
-- (요금표 'through November 30, 2026', Venice는 $2.5/$0.125/$12.5 → $5/$0.25/$25 가정). 할인가 120드립 → 정가 240드립, 할인 표시를 지운다.
-- 실행 전 Venice 단가를 확인한다: pnpm models:sync (또는 /admin/costs '단가 동기화') 뒤 SELECT * FROM venice_prices WHERE model_id = 'gemini-4-argon';
-- Venice가 아직 할인 단가면 실행을 미룬다(원가가 그대로인데 값만 오른다).
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-01-argon-price.sql   (두 번 실행해도 결과가 같다)
-- 되돌리기: UPDATE ai_models SET cost = 120, list_cost = 240, badge = 'sale' WHERE id = 'gemini-4-argon';

UPDATE ai_models SET cost = 240, list_cost = NULL, badge = '', updated_at = now() WHERE id = 'gemini-4-argon';

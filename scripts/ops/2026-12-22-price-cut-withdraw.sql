-- 2026-12-22 판매가 인하를 거둔다 (16:44 운영 실행). 1) 이 파일 → 2) scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql
-- 가격 인하 공지·홈 배너·개발자 노트를 내리고, 고정가 공지의 표를 인하 전 가격으로 고친다. 지우지 않으므로 published·active를 되돌리면 복구된다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
DO $do$
DECLARE n int;
BEGIN
  UPDATE notices SET published = false, pinned = false, updated_at = now() WHERE id = '3f0c6c52-7f0e-4c0b-9a57-20261222c0de' AND published;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION '가격 인하 공지 %건', n; END IF;
  UPDATE banners SET active = false WHERE id = '8a6d1b34-52c9-4e1f-b0d3-20261222ba00' AND active;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION '가격 인하 배너 %건', n; END IF;
  UPDATE dev_notes SET published = false, updated_at = now() WHERE id = '4c9abb35-ae37-4747-830f-6d8f978be1c0' AND published;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION '개발자 노트 %건', n; END IF;
  UPDATE notices SET body = replace(body, $old$· GPT-6 Luna: 10 / 14 / 22크라운
· GPT-6.1 Terra: 35 / 49 / 77크라운
· Gemini 3.8 Flash: 50 / 70 / 110크라운
· Gemini Helium: 70 / 77 / 91크라운
· Claude Sonnet 5.5: 100 / 125 / 175크라운
· Gemini 4 Carbon: 200 / 280 / 440크라운
· Claude Opus 5.5: 200 / 250 / 350크라운$old$, $new$· GPT-6 Luna: 10 / 14 / 22크라운
· GPT-6.1 Terra: 35 / 49 / 77크라운
· Gemini 3.8 Flash: 60 / 84 / 132크라운
· GPT-6 Sol: 70 / 98 / 154크라운
· Claude Sonnet 5.5: 120 / 150 / 210크라운
· Gemini 4 Hydrogen: 150 / 210 / 330크라운
· Gemini 4 Carbon: 240 / 336 / 528크라운
· Claude Opus 5.5: 240 / 300 / 420크라운$new$), updated_at = now()
  WHERE id = '1c1db5d5-db66-4ec1-a454-657f2260b1e4' AND position($old$· GPT-6 Luna: 10 / 14 / 22크라운
· GPT-6.1 Terra: 35 / 49 / 77크라운
· Gemini 3.8 Flash: 50 / 70 / 110크라운
· Gemini Helium: 70 / 77 / 91크라운
· Claude Sonnet 5.5: 100 / 125 / 175크라운
· Gemini 4 Carbon: 200 / 280 / 440크라운
· Claude Opus 5.5: 200 / 250 / 350크라운$old$ in body) > 0;
  GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION '고정가 공지 %건', n; END IF;
END
$do$;
COMMIT;

-- 아른 GL 오픈: 홈 맨 위에 GL 섹션, 상단 캐러셀 첫 장에 GL 배너 (그랩잇 걸룰즈 팬미팅 광고로 들어오는 GL 팬이 첫 화면에서 보게)
-- 순서: GL 그림 파일이 든 코드 배포 → scripts/ops/2026-11-11-gl-seed-characters.sql(GL 8작) → 이 파일. 한 트랜잭션.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-11-gl-home-landing.sql   (두 번 실행해도 결과가 같다)
-- 홈 GL 섹션(kind gl)은 추천 관계 장르가 '전체'·'GL'인 방문자에게만 보인다(BL·HL을 고른 사람에게는 숨김, lib/queries/home.ts).
-- 광고가 끝나면 /admin/home-sections에서 섹션 순서를 내리고, /admin/banners에서 배너를 끄거나 순서를 바꾼다(SQL 없음).
-- 되돌리기: DELETE FROM home_sections WHERE kind = 'gl'; DELETE FROM banners WHERE image_url = '/seed/banners/featured-gl.webp';
-- 실행 후 확인:
--   SELECT title, kind, sort_order FROM home_sections WHERE active ORDER BY sort_order LIMIT 3;
--   SELECT label, title, href, sort_order FROM banners WHERE type = 'hero' AND active ORDER BY sort_order LIMIT 3;

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1) 홈 GL 섹션: 없으면 맨 앞에 넣고, 관리자가 먼저 만들어 둔 게 있으면 켜서 맨 앞으로 옮긴다.
INSERT INTO home_sections (title, kind, param, sort_order)
SELECT 'GL · 여자와 여자의 이야기', 'gl', '', coalesce((SELECT min(sort_order) FROM home_sections), 0) - 1
WHERE NOT EXISTS (SELECT 1 FROM home_sections WHERE kind = 'gl');

UPDATE home_sections
SET active = true,
    sort_order = (SELECT coalesce(min(sort_order), 0) FROM home_sections WHERE kind <> 'gl') - 1
WHERE kind = 'gl'
  AND (NOT active OR sort_order >= (SELECT coalesce(min(sort_order), 0) FROM home_sections WHERE kind <> 'gl'));

-- 2) 상단 캐러셀 첫 장 GL 배너(그림: scripts/art/manifest.ts BANNER_ART featured-gl). /gl 탭으로 보낸다.
INSERT INTO banners (type, label, title, subtitle, image_url, href, tags, sort_order)
SELECT 'hero', 'GL 오픈', '여자와 여자의 이야기, GL', '걸크러시 언니부터 7년 만의 재회까지, 아른 오피셜 GL 8작',
       '/seed/banners/featured-gl.webp', '/gl', '["#GL","#여성향"]'::jsonb,
       coalesce((SELECT min(sort_order) FROM banners WHERE type = 'hero'), 0) - 1
WHERE NOT EXISTS (SELECT 1 FROM banners WHERE image_url = '/seed/banners/featured-gl.webp');

COMMIT;

-- 서비스·재화 이름 변경(정책안 v2.8, 2026-11-02): Drip Chat·드립챗 → 아른, 드립 온리 → 아른 온리, 재화 드립 → 크라운.
-- 코드의 이름(APP_NAME·POINT_NAME·STAR_NAME)과 화면 문구는 새 코드 배포로 바뀌고, 이 SQL은 운영자가 DB에 넣어 둔 화면 글자만 바꾼다.
-- 대상: 홈 섹션 제목, 배너 라벨·제목·부제, 쿠폰 이름. 지난 공지와 거래 내역 설명은 그때 기록이라 그대로 둔다.
-- '드립니다'처럼 동사 '드리다'의 활용은 바꾸지 않는다(뒤에 '니'·'시'가 오면 건너뜀).
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-02-areun-names.sql   (두 번 실행해도 결과가 같다)
-- 확인: SELECT title FROM home_sections; SELECT label, title, subtitle FROM banners; SELECT code, title FROM coupons;
-- 되돌리기: 같은 방법으로 반대로 바꾼다(아른 → Drip Chat 등). 실행 전 위 확인 쿼리 결과를 남겨 둔다.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION pg_temp.areun_rename(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
    replace(replace(replace(t, 'Drip Chat', '아른'), '드립챗', '아른'), '드립 온리', '아른 온리'),
    '드립(?![니시])', '크라운', 'g')
$$;

UPDATE home_sections SET title = pg_temp.areun_rename(title)
WHERE title ~ '(Drip Chat|드립)';

UPDATE banners
SET label = pg_temp.areun_rename(label), title = pg_temp.areun_rename(title), subtitle = pg_temp.areun_rename(subtitle)
WHERE label || title || subtitle ~ '(Drip Chat|드립)';

UPDATE coupons SET title = pg_temp.areun_rename(title)
WHERE title ~ '(Drip Chat|드립)';

COMMIT;

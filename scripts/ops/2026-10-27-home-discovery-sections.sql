-- Drip Chat 홈 탐색 섹션: 급상승 신작·오늘의 남주 TOP 10 (홈 탐색 섹션 코드 배포 직후 실행, 한 트랜잭션)
-- 두 섹션을 지금 홈 섹션들보다 앞(홈 맨 위 두 줄, 띠 배너 앞)에 넣는다. 다른 섹션의 순서·제목은 그대로 둔다.
-- 코드 배포 전에 실행해도 홈은 모르는 kind를 건너뛸 뿐 오류가 나지 않지만, 관리자 화면에 기준 이름이 없으므로 배포 뒤에 실행한다.
-- 넣은 뒤 순서·제목은 /admin/home-sections에서 바꾼다. 탐색 탭 고정 태그는 /admin/tags에서 고른다(SQL 없음).
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-10-27-home-discovery-sections.sql   (두 번 실행해도 결과가 같다)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 같은 kind가 이미 있으면(관리자가 먼저 만들었거나 두 번째 실행) 넣지 않는다.
INSERT INTO home_sections (title, kind, param, sort_order)
SELECT v.title, v.kind, '', (SELECT coalesce(min(sort_order), 0) FROM home_sections) - 2 + v.pos
FROM (VALUES
  ('급상승 신작', 'rising', 0),
  ('오늘의 남주 TOP 10', 'male_today', 1)
) AS v(title, kind, pos)
WHERE NOT EXISTS (SELECT 1 FROM home_sections h WHERE h.kind = v.kind);

COMMIT;

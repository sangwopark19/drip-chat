-- Drip Chat 카테고리를 투킷 제작 화면의 12종으로 바꾼다 (투킷식 제작 화면 코드 배포 직후 실행, 한 트랜잭션)
-- 새 12종을 넣고(이름·순서는 scripts/seed-data.ts CATEGORIES), 이전 14종을 쓰던 캐릭터·홈 섹션·배너 링크를 새 id로 옮긴 뒤 이전 카테고리를 지운다.
-- 매핑(scripts/seed-data.ts CATEGORY_RENAMES): romance→romance, rofan→fantasy, office→romance, school→sports, idol→drama,
--   game→simulation, fantasy→fantasy, sf→fantasy, mystery→horror, healing→comic, comedy→comic, simulation→simulation, horror→horror, action→action
-- characters.category_id는 categories를 ON DELETE SET NULL로 참조하므로, 옮기기 전에 지우면 카테고리가 빈 값이 된다. 순서를 지킨다.
-- 매핑에 없는 카테고리를 쓰는 캐릭터가 있으면 '기타'(other)로 옮긴다. 홈 섹션은 아는 id만 옮긴다.
-- 시드가 만든 홈 섹션 두 개(로판 속으로 빙의·야근보다 짜릿한 오피스)는 제목도 새 카테고리에 맞춘다. 순서·켜짐은 그대로 둔다.
-- SQL로 바꾸므로 characters.updated_at은 바뀌지 않는다(편집 화면의 동시 수정 확인에 영향 없음).
-- 관계 장르(characters.pairing)는 건드리지 않는다. 새 제작 화면은 저장할 때 카테고리·해시태그로 다시 계산한다(lib/pairing.ts pairingFromTaxonomy).
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-10-30-tookit-categories.sql   (두 번 실행해도 결과가 같다)
--
-- 실행 전 확인:
--   SELECT category_id, count(*) FROM characters GROUP BY 1 ORDER BY 1;
--   SELECT id, title, kind, param, active FROM home_sections WHERE kind = 'category' ORDER BY sort_order;
--   SELECT id, type, title, href FROM banners WHERE href LIKE '/category/%';
-- 실행 후 확인:
--   SELECT id, name, sort_order FROM categories ORDER BY sort_order;                                  -- 새 12종만
--   SELECT category_id, count(*) FROM characters GROUP BY 1 ORDER BY 1;                               -- 실행 전 건수가 매핑대로 합쳐짐
--   SELECT count(*) FROM characters c WHERE c.category_id IS NOT NULL
--     AND NOT EXISTS (SELECT 1 FROM categories k WHERE k.id = c.category_id);                         -- 0
--   SELECT id, title, param FROM home_sections WHERE kind = 'category'
--     AND param NOT IN (SELECT id FROM categories);                                                    -- 0행

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1) 새 카테고리 12종 (이미 있으면 이름·순서를 맞춘다)
INSERT INTO categories (id, name, sort_order) VALUES
  ('simulation', '시뮬레이션', 0),
  ('romance', '로맨스', 1),
  ('fantasy', '판타지/SF', 2),
  ('drama', '드라마', 3),
  ('martial', '무협/사극', 4),
  ('gl', 'GL', 5),
  ('bl', 'BL', 6),
  ('horror', '공포/추리', 7),
  ('action', '액션', 8),
  ('comic', '코믹/일상', 9),
  ('sports', '스포츠/학원', 10),
  ('other', '기타', 11)
ON CONFLICT (id) DO UPDATE SET name = excluded.name, sort_order = excluded.sort_order;

-- 2) 이전 id → 새 id (id가 그대로인 것은 뺐다)
CREATE TEMP TABLE category_renames (old_id text PRIMARY KEY, new_id text NOT NULL) ON COMMIT DROP;
INSERT INTO category_renames (old_id, new_id) VALUES
  ('rofan', 'fantasy'),
  ('office', 'romance'),
  ('school', 'sports'),
  ('idol', 'drama'),
  ('game', 'simulation'),
  ('sf', 'fantasy'),
  ('mystery', 'horror'),
  ('healing', 'comic'),
  ('comedy', 'comic');

-- 3) 캐릭터 (삭제한 캐릭터 포함). 매핑에 없는 이전 카테고리는 기타로
UPDATE characters AS c SET category_id = r.new_id
FROM category_renames AS r
WHERE c.category_id = r.old_id;

UPDATE characters SET category_id = 'other'
WHERE category_id IS NOT NULL
  AND category_id NOT IN ('simulation', 'romance', 'fantasy', 'drama', 'martial', 'gl', 'bl', 'horror', 'action', 'comic', 'sports', 'other');

-- 4) 홈 섹션: 시드가 만든 두 섹션은 제목도 바꾸고, 나머지 카테고리 섹션은 id만 옮긴다
UPDATE home_sections SET title = '판타지/SF 속으로'
WHERE kind = 'category' AND param = 'rofan' AND title = '로판 속으로 빙의';
UPDATE home_sections SET title = '설렘 가득 로맨스'
WHERE kind = 'category' AND param = 'office' AND title = '야근보다 짜릿한 오피스';

UPDATE home_sections AS h SET param = r.new_id
FROM category_renames AS r
WHERE h.kind = 'category' AND h.param = r.old_id;

-- 5) 배너 링크 (/category/<id>)
UPDATE banners AS b SET href = '/category/' || r.new_id
FROM category_renames AS r
WHERE b.href = '/category/' || r.old_id;

-- 6) 이전 카테고리 삭제 (이제 아무도 참조하지 않는다)
DELETE FROM categories
WHERE id NOT IN ('simulation', 'romance', 'fantasy', 'drama', 'martial', 'gl', 'bl', 'horror', 'action', 'comic', 'sports', 'other');

COMMIT;

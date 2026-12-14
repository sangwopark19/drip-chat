-- 로맨스판타지 카테고리 복원. 배포 후 한 번 적용한다. 재실행해도 기존 분류·태그·관계 장르·홈 섹션은 바뀌지 않는다.
-- 카테고리를 옮기는 2026-10-30-tookit-categories.sql은 다시 실행하지 않는다.
INSERT INTO categories (id, name, sort_order)
VALUES ('rofan', '로맨스판타지', 12)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
WHERE categories.name IS DISTINCT FROM EXCLUDED.name;

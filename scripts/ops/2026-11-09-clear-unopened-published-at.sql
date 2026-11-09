-- 전체 공개한 적 없이 비공개·링크 공개로 등록된 작품의 공개 시각을 비운다(firstPublicAt 코드 배포 뒤 한 번, 사용자 승인 후 실행).
-- 예전 코드는 비공개·링크 공개 등록에도 published_at을 찍어서, 지금 등록된 작품은 나중에 전체 공개해도 아른 온리 신작 30일 가산이 등록일부터 지나간다.
-- 공개 범위를 바꾼 기록(수정 등록의 visibility 항목, 운영자 조치)이 있는 작품은 전체 공개한 적이 있을 수 있어 건드리지 않는다.
-- 운영 데이터 정리에서 공개 작품을 SQL로 비공개로 돌리면 기록이 남지 않으므로, 이 파일을 그 정리보다 먼저 실행한다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-09-clear-unopened-published-at.sql   (두 번 실행해도 결과가 같다)
-- 확인(실행 전·후):
--   SELECT c.id, c.name, c.visibility, c.review_status, c.published_at, c.created_at, c.chat_count FROM characters c
--   WHERE c.status = 'published' AND c.visibility IN ('private', 'link') AND c.published_at IS NOT NULL
--     AND NOT EXISTS (SELECT 1 FROM character_updates u WHERE u.character_id = c.id AND u.fields ? 'visibility')
--     AND NOT EXISTS (SELECT 1 FROM admin_actions a WHERE a.target_type = 'character' AND a.target_id = c.id::text AND a.action ~ '전체 공개|비공개|링크 공개')
--   ORDER BY c.created_at;
--   실행 전 결과를 남겨 둔다. 실행 후에는 0행이어야 한다.
-- 되돌리기: 남겨 둔 실행 전 결과의 published_at으로 되돌린다.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

UPDATE characters c
SET published_at = NULL
WHERE c.status = 'published'
  AND c.visibility IN ('private', 'link')
  AND c.published_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM character_updates u WHERE u.character_id = c.id AND u.fields ? 'visibility')
  AND NOT EXISTS (SELECT 1 FROM admin_actions a WHERE a.target_type = 'character' AND a.target_id = c.id::text AND a.action ~ '전체 공개|비공개|링크 공개');

COMMIT;

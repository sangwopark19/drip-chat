-- 아른 GL 관계 장르 추가: 이미 올라온 GL 캐릭터의 관계 장르를 '커플링 없음'(none)에서 GL(gl)로 바꾼다 (GL 코드 배포 직후 실행, 한 트랜잭션)
-- 규칙은 lib/pairing.ts pairingFromTaxonomy와 같다: BL 카테고리·#BL·#HL이 없고, GL 카테고리이거나 #GL 태그(대소문자 무시)가 있으면 GL.
-- 지금 'none'인 행만 바꾼다. BL·HL·BL·HL 모두로 계산된 행과 아직 고르지 않은 초안('')은 그대로 둔다(초안은 저장할 때 다시 계산된다).
-- SQL로 바꾸므로 characters.updated_at은 바뀌지 않는다(편집 화면의 동시 수정 확인에 영향 없음).
-- 이전 코드는 'gl'을 모르는 값으로 읽어 '커플링 없음'처럼 다룬다(배지 없음·BL·HL 필터에서 빠짐·페르소나 자동 선택 없음). 코드만 되돌려도 화면은 실행 전과 같다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-05-gl-pairing.sql   (두 번 실행해도 결과가 같다)
--
-- 실행 전 확인 (바뀔 행 수와 이름):
--   SELECT c.id, c.name, c.status, c.category_id FROM characters c
--   WHERE c.pairing = 'none' AND c.category_id IS DISTINCT FROM 'bl'
--     AND (c.category_id = 'gl' OR EXISTS (SELECT 1 FROM character_tags ct JOIN tags t ON t.id = ct.tag_id
--          WHERE ct.character_id = c.id AND lower(trim(t.name)) = 'gl'))
--     AND NOT EXISTS (SELECT 1 FROM character_tags ct JOIN tags t ON t.id = ct.tag_id
--          WHERE ct.character_id = c.id AND lower(trim(t.name)) IN ('bl', 'hl'));
-- 실행 후 확인:
--   SELECT pairing, count(*) FROM characters GROUP BY 1 ORDER BY 1;   -- gl이 위 행 수만큼, none이 그만큼 줄어듦

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

UPDATE characters c
SET pairing = 'gl'
WHERE c.pairing = 'none'
  AND c.category_id IS DISTINCT FROM 'bl'
  AND (
    c.category_id = 'gl'
    OR EXISTS (
      SELECT 1 FROM character_tags ct JOIN tags t ON t.id = ct.tag_id
      WHERE ct.character_id = c.id AND lower(trim(t.name)) = 'gl'
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM character_tags ct JOIN tags t ON t.id = ct.tag_id
    WHERE ct.character_id = c.id AND lower(trim(t.name)) IN ('bl', 'hl')
  );

COMMIT;

-- 클로즈베타 1기 지정 채우기: 개발용 3만 크라운을 이미 받은 선정 제작자를 베타 제작자 1기·활동 중으로 지정한다.
-- 배경: 3만 크라운 수령(lib/beta-creator-crowns.ts)이 파운딩 지정을 하지 않아, 12-06 운영 관리자 화면 기준 선정 제작자 전원이
--       '베타 제작자' 칸이 비어 있었다. 이대로면 유료 대화 정산 때 배분율 +3%p가 붙지 않는다.
--       이 PR부터는 수령할 때 자동으로 지정하므로, 이 SQL은 그 전에 받은 계정만 채운다.
-- 박탈(revoked)된 계정은 건드리지 않는다. 이미 지정된 시각(founding_since)이 있으면 그대로 두고, 없으면 크라운 받은 시각을 쓴다.
-- 같은 계정을 다시 지정해도 결과가 같아 두 번 실행해도 된다.
-- 실행(이 PR 운영 반영 뒤): supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-06-closed-beta-founding-backfill.sql
-- 확인: SELECT u.name, u.founding_status, u.founding_cohort, u.founding_since FROM "user" u JOIN beta_creator_recipients r ON r.granted_user_id = u.id ORDER BY r.granted_at;
-- 되돌리기: 아래 UPDATE 전 상태가 모두 founding_status = '' 였다면
--   UPDATE "user" SET founding_status = '', founding_cohort = NULL, founding_since = NULL, founding_miss_months = 0
--   WHERE id IN (SELECT granted_user_id FROM beta_creator_recipients WHERE granted_user_id IS NOT NULL) AND founding_cohort = 1;

BEGIN;

-- 바꾸기 전 상태를 남긴다(결과 창에서 확인).
SELECT u.id, u.name, u.founding_status, u.founding_cohort, u.founding_since, r.granted_at
FROM "user" u
JOIN beta_creator_recipients r ON r.granted_user_id = u.id
ORDER BY r.granted_at;

UPDATE "user" u
SET founding_status = 'active',
    founding_cohort = 1,
    founding_miss_months = 0,
    founding_since = coalesce(u.founding_since, r.granted_at, now())
FROM beta_creator_recipients r
WHERE r.granted_user_id = u.id
  AND r.granted_at IS NOT NULL
  AND u.founding_status <> 'revoked'
  AND (u.founding_status <> 'active' OR u.founding_cohort IS DISTINCT FROM 1);

SELECT u.name, u.founding_status, u.founding_cohort, u.founding_since
FROM "user" u
JOIN beta_creator_recipients r ON r.granted_user_id = u.id
ORDER BY r.granted_at;

COMMIT;

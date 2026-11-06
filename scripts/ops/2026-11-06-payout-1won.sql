-- 현금 정산 환산 1플로린 0.8원 → 1원(2026-11-06 사용자 결정, STAR_WON). 이 코드 배포 뒤 한 번 실행한다.
-- payout_requests는 환산율을 저장하지 않고 신청 때 계산한 원천징수(withholding)·실지급액(net)만 남긴다.
-- 0.8원 코드(2026-11-05 18시대 KST 운영 반영)로 신청해 아직 지급하지 않은 몫(status = 'requested')을 1원 기준으로 다시 계산한다
-- (lib/payouts.ts payoutWithholding과 같은 식: 소득세 3%·지방소득세 10% 각각 10원 미만 절사, 소득세 1,000원 미만이면 0).
-- 대상은 2026-11-05 0시(KST) 이후 신청이다. 그 가운데 0.8원 반영 전·이 코드 반영 뒤 신청은 이미 1원 기준이라 같은 값이 나온다.
-- 0.8원으로 0원이 된 1플로린 신청(net = 0)도 시각으로 골라 1원으로 고친다. 그 전 신청(2026-11 전 net 0 포함)·지급 완료·반려 건은 그대로 둔다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-06-payout-1won.sql   (두 번 실행해도 결과가 같다)
-- 확인(실행 전·후): SELECT id, stars, withholding, net, created_at FROM payout_requests WHERE status = 'requested' AND created_at >= '2026-11-05T00:00:00+09:00' ORDER BY created_at;
--   실행 전 결과를 남겨 둔다. 바뀔 행이 없으면(0.8원 기간에 신청이 없었으면) 아무것도 바꾸지 않는다.
-- 되돌리기: 남겨 둔 실행 전 결과의 withholding·net으로 되돌린다.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

WITH calc AS (
  SELECT id, stars::bigint AS gross, (stars::bigint * 3 / 1000) * 10 AS income_tax
  FROM payout_requests
  WHERE status = 'requested' AND created_at >= '2026-11-05T00:00:00+09:00'
), tax AS (
  SELECT id, gross,
    CASE WHEN income_tax < 1000 THEN 0 ELSE income_tax + (income_tax / 100) * 10 END AS withholding
  FROM calc
)
UPDATE payout_requests p
SET withholding = tax.withholding, net = tax.gross - tax.withholding
FROM tax
WHERE p.id = tax.id AND (p.withholding, p.net) IS DISTINCT FROM (tax.withholding::integer, (tax.gross - tax.withholding)::integer);

COMMIT;

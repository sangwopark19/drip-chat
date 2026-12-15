-- 두 WebP 파일과 포스터 표시 코드가 운영에 올라간 뒤 실행한다.
-- 같은 이벤트의 기존 배너(관리자가 끈 배너 포함)는 건드리지 않는다.
-- 중단하거나 이전 코드로 되돌릴 때는 먼저 /admin/banners에서 두 배너를 끈다.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

WITH posters(image_url, href, sort_order, ends_at) AS (
  VALUES
    ('/seed/banners/posters/christmas-gift.webp', '/events/christmas-gift', -2, timestamptz '2027-01-04 00:00+09'),
    ('/seed/banners/posters/christmas-contest.webp', '/events/christmas', -1, timestamptz '2027-01-01 00:00+09')
)
INSERT INTO public.banners (type, title, image_url, href, sort_order, ends_at)
SELECT 'hero', '', p.image_url, p.href, p.sort_order, p.ends_at
FROM posters p
WHERE now() < p.ends_at AND NOT EXISTS (
  SELECT 1 FROM public.banners b
  WHERE b.type = 'hero' AND (b.image_url = p.image_url OR b.href = p.href)
)
RETURNING id, title, href, sort_order, ends_at;

COMMIT;

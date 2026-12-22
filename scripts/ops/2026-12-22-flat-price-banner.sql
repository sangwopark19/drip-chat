-- 메시지 1회 고정가(정액제)를 알리는 홈 상단 배너와 개발자 노트 (2026-12-22).
--
-- 순서: 2026-12-22-flat-price-notice.sql(공지) → 정액제 코드 승격 → 이 SQL. 배너 그림(/seed/banners/flat-price.webp)이 그 코드에 들어 있다.
-- 배너는 가격 인하 배너(-3) 다음 장이다. 크리스마스 배너와 정렬값(-2)이 같고 더 새것이라 그 앞에 온다. 2027-01-22 0시(한국 시각)에 저절로 내려간다.
-- 개발자 노트는 SQL로 넣어 디스코드에 올라가지 않는다. 디스코드에도 올릴 때는 승인받은 뒤 /admin/dev-notes에서 이 노트를 한 번 저장한다.
-- 두 번 실행해도 다시 넣지 않고, 관리자가 고치거나 끈 값도 되돌리지 않는다.
-- 내릴 때: UPDATE banners SET active = false WHERE id = '6ee42c77-73e6-4735-85b2-ebe87e29cd4a';
--          UPDATE dev_notes SET published = false WHERE id = '4c9abb35-ae37-4747-830f-6d8f978be1c0';
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

INSERT INTO public.banners (id, type, label, title, subtitle, image_url, href, sort_order, ends_at)
VALUES ('6ee42c77-73e6-4735-85b2-ebe87e29cd4a', 'hero', '메시지 1회 고정가', '답변이 길어져도 더 안 받아요', '보내기 전에 보이는 크라운이 전부예요',
  '/seed/banners/flat-price.webp', '/notices/1c1db5d5-db66-4ec1-a454-657f2260b1e4', -2, timestamptz '2027-01-22 00:00+09')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.dev_notes (id, title, summary, items, published, published_at)
VALUES ('4c9abb35-ae37-4747-830f-6d8f978be1c0', '메시지 1회 고정가로 바꿨어요',
  '답변이 끝난 뒤 더 나가던 크라운을 없앴어요. 보내기 전에 보이는 값이 전부예요.',
  '[{"kind":"improve","text":"답변이 길어져도, 로어북이 많이 적용돼도 처음에 본 크라운만 나가요.","requested":false},
    {"kind":"improve","text":"긴 답변은 길이마다 정해진 값이 붙고, 채팅 설정에서 고르기 전에 볼 수 있어요.","requested":false},
    {"kind":"improve","text":"크라운이 모자라면 길이를 줄여 보내지 않고, 보내기 전에 알려 드려요.","requested":false},
    {"kind":"new","text":"요금 안내에 모델별 답변 글자 수와 한 번에 나가는 최대 크라운을 적었어요.","requested":false},
    {"kind":"fix","text":"장면 이미지를 자동으로 만들 때 그 값이 입력창의 1회 값에서 빠져 있던 문제를 고쳤어요.","requested":false},
    {"kind":"fix","text":"제작자가 긴 답변을 권장한 작품은 작품 소개의 1회 값에도 그 몫을 넣었어요.","requested":false}]'::jsonb,
  true, now())
ON CONFLICT (id) DO NOTHING;

COMMIT;

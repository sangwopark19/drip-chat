-- 판매가 인하를 알리는 고정 공지와 홈 상단 첫 배너 (2026-12-22).
--
-- 순서: 배너 그림(/seed/banners/price-down.webp)이 든 코드를 운영에 반영한 뒤 이 SQL을 실행하고,
--       바로 이어서 2026-12-22-model-lineup-pricing.sql로 가격을 바꾼다(공지가 먼저다).
-- 두 번 실행해도 같은 공지·배너를 다시 넣지 않고, 관리자가 고치거나 끈 값도 되돌리지 않는다.
-- 배너는 2027-01-22 0시(한국 시각)에 저절로 내려간다. 공지 고정은 /admin/notices에서 푼다.
-- 내릴 때: UPDATE notices SET published = false WHERE id = '3f0c6c52-7f0e-4c0b-9a57-20261222c0de';
--          UPDATE banners SET active = false WHERE id = '8a6d1b34-52c9-4e1f-b0d3-20261222ba00';
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';

INSERT INTO public.notices (id, category, title, body, pinned, published)
VALUES ('3f0c6c52-7f0e-4c0b-9a57-20261222c0de', 'update', '대화 가격 확 내렸어요! 같은 크라운으로 20% 더 대화해요',
$body$오늘(12월 22일)부터 대화 모델 4종의 가격이 내려가요. 쿠폰도, 조건도 없어요. 모두에게 바로 적용되고, 이미 가지고 있던 크라운도 새 가격으로 쓸 수 있어요.

■ 이만큼 내렸어요 (기본 답변 한 번)
· Gemini 3.8 Flash: 60 → 50크라운
· Claude Sonnet 5.5: 120 → 100크라운
· Gemini 4 Carbon: 240 → 200크라운
· Claude Opus 5.5: 240 → 200크라운

네 모델 모두 같은 크라운으로 대화를 20% 더 할 수 있어요. 3,000크라운이면 Gemini 3.8 Flash 답변을 50번 받을 수 있었는데, 이제 60번 받을 수 있어요.

■ 새 모델 Gemini Helium도 왔어요
묘사와 전개가 풍부한 새 Gemini를 답변 한 번 70크라운에 만나 보세요.

■ 두 모델은 더 싼 모델로 이어져요
· GPT-6 Sol(70크라운)을 쓰던 대화방 → GPT-6.1 Terra(35크라운)
· Gemini 4 Hydrogen(150크라운)을 쓰던 대화방 → Gemini Helium(70크라운)
지난 대화는 그대로 남아 있어요. 다른 모델이 더 좋다면 대화방에서 언제든 바꿀 수 있어요.

GPT-6 Luna(10크라운)와 GPT-6.1 Terra(35크라운)의 가격은 그대로예요.

■ 제작자분들께
배분율은 그대로예요. 플로린은 이용자가 쓴 유료 크라운에 배분율을 곱해 쌓이기 때문에, 답변 한 번에 쌓이는 플로린은 가격이 내려간 만큼 줄어요. 이용자가 쓴 크라운이 같으면 쌓이는 플로린도 같아요.
권장 모델이 GPT-6 Sol이나 Gemini 4 Hydrogen인 작품은 위와 같은 모델로 자동으로 바뀌어요. 다시 심사받지 않아도 되고, 작품 수정 화면에서 다른 모델로 바꿀 수 있어요.$body$, true, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.banners (id, type, label, title, subtitle, image_url, href, sort_order, ends_at)
VALUES ('8a6d1b34-52c9-4e1f-b0d3-20261222ba00', 'hero', '가격 인하', '대화 가격 확 내렸어요', '모델 4종, 같은 크라운으로 20% 더 대화해요',
  '/seed/banners/price-down.webp', '/notices/3f0c6c52-7f0e-4c0b-9a57-20261222c0de', -3, timestamptz '2027-01-22 00:00+09')
ON CONFLICT (id) DO NOTHING;

COMMIT;

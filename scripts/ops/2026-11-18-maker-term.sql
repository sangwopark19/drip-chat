-- 호칭 통일(2026-11-18): '크리에이터'·'작가' → '제작자'. 앵챗 이용자 대부분이 두 말을 싫어해 사용자가 정했다.
-- 코드의 화면 문구·정책 문서는 새 코드 배포로 바뀌고, 이 SQL은 운영 DB에 들어 있는 화면 글자만 바꾼다.
-- 대상: 공지 제목·본문(지금 남은 건 2026-10-14 「크리에이터 클럽과 스타 수익 안내」), 홈 섹션 제목, 배너 라벨·제목·부제,
--       탈퇴 계정 이름('탈퇴한 크리에이터'), 공식 캐릭터 「도재윤」 프롬프트·로어북의 '작가 명령' 문구(화면에는 안 보이고 AI만 읽는다).
-- 이용자가 쓴 캐릭터·게시글·댓글·닉네임, 이미 보낸 알림, 거래 내역 설명은 바꾸지 않는다.
-- '작가'는 앞 글자가 공·백·진·벽(공작가·백작가·사진작가·새벽작가)이면 건너뛴다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-11-18-maker-term.sql   (두 번 실행해도 결과가 같다)
-- 실행 전·후 확인(결과를 남겨 둔다):
--   SELECT id, title, body FROM notices WHERE title || body ~ '(크리에이터|작가)';
--   SELECT id, title FROM home_sections WHERE title ~ '(크리에이터|작가)';
--   SELECT id, label, title, subtitle FROM banners WHERE label || title || subtitle ~ '(크리에이터|작가)';
--   SELECT id, name FROM "user" WHERE id = 'withdrawn-creator';
--   SELECT id, (system_prompt ~ '작가 명령') AS prompt_old, (keyword_books::text ~ '작가 명령') AS books_old FROM characters WHERE id = 'b7477666-7590-4566-9548-99a44d0c39f9';
-- 되돌리기: 실행 전 확인 결과로 되돌린다(이 SQL의 반대 방향 replace).

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION pg_temp.maker_term(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(replace(t, '크리에이터', '제작자'), '(?<![공백진벽])작가', '제작자', 'g')
$$;

UPDATE notices SET title = pg_temp.maker_term(title), body = pg_temp.maker_term(body)
WHERE title || body ~ '(크리에이터|(?<![공백진벽])작가)';

UPDATE home_sections SET title = pg_temp.maker_term(title)
WHERE title ~ '(크리에이터|(?<![공백진벽])작가)';

UPDATE banners
SET label = pg_temp.maker_term(label), title = pg_temp.maker_term(title), subtitle = pg_temp.maker_term(subtitle)
WHERE label || title || subtitle ~ '(크리에이터|(?<![공백진벽])작가)';

UPDATE "user" SET name = '탈퇴한 제작자' WHERE id = 'withdrawn-creator' AND name = '탈퇴한 크리에이터';

UPDATE characters
SET system_prompt = replace(system_prompt, '작가 명령', '제작자 명령'),
    keyword_books = replace(keyword_books::text, '[작가 명령 ', '[제작자 명령 ')::jsonb
WHERE id = 'b7477666-7590-4566-9548-99a44d0c39f9'
  AND (system_prompt LIKE '%작가 명령%' OR keyword_books::text LIKE '%[작가 명령 %');

COMMIT;

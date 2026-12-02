-- 개발자 노트 첫 내용: 11월 운영 반영분 중 이용자에게 보여도 되는 변경 7건 + 개설 노트 1건 + '지금 살펴보고 있어요' 5건.
-- 마이그레이션 0022_dev_notes가 적용된 배포 뒤에 한 번 실행한다. 같은 제목이 있으면 넣지 않아 두 번 실행해도 결과가 같다.
-- 원가·공급사·관리자 도구·결제 내부·보안 세부·개인정보·의견 보낸 분 이름·확정 안 된 날짜는 넣지 않았다(lib/dev-notes/shared.ts).
-- SQL로 넣은 노트는 피드백 연결이 없어 반영 알림을 보내지 않는다. 고칠 때는 /admin/dev-notes에서 고친다.
-- 실행: supabase db query --linked --workdir <폴더> -f scripts/ops/2026-12-02-dev-notes-seed.sql
-- 확인: SELECT title, published_at FROM dev_notes ORDER BY published_at DESC; SELECT title, status FROM dev_roadmap ORDER BY sort_order;
-- 되돌리기: DELETE FROM dev_notes WHERE title IN (아래 제목들); DELETE FROM dev_roadmap WHERE title IN (아래 제목들);

BEGIN;

INSERT INTO dev_notes (title, summary, items, published, published_at)
SELECT v.title, v.summary, v.items::jsonb, true, v.published_at::timestamptz
FROM (VALUES
  ('긴 대화에서 기억이 더 정확해졌어요',
   '대화가 길어질수록 앞 내용을 놓치던 문제를 고쳤어요.',
   '[{"kind":"fix","text":"대화가 길어지면 기억(메모리북) 끝부분이 잘리던 문제를 고쳤어요.","requested":false},
     {"kind":"improve","text":"지난 장면을 떠올릴 때 한쪽 기억에만 쏠리지 않고 여러 기억을 고르게 찾아요.","requested":false}]',
   '2026-11-06 19:00:00+09'),
  ('대화가 정한 길이와 약속을 더 잘 지켜요',
   '',
   '[{"kind":"fix","text":"제작자가 짧게 답하도록 정한 작품에서 답변이 길게 늘어나던 문제를 고쳤어요.","requested":false},
     {"kind":"fix","text":"대화를 요약할 때 캐릭터와 함께 정한 순서·약속·조건이 빠지지 않게 했어요.","requested":false}]',
   '2026-11-11 18:00:00+09'),
  ('GL 장르를 열었어요',
   '',
   '[{"kind":"new","text":"여성향 GL 작품을 모아 보는 GL 탭을 열고, 공식 GL 작품 8편을 더했어요.","requested":false}]',
   '2026-11-11 19:00:00+09'),
  ('피드백함을 열었어요',
   '불편한 점이나 바라는 기능을 운영팀에 바로 보낼 수 있어요.',
   '[{"kind":"new","text":"글·스크린샷·파일로 의견을 보내고, 운영팀 답장을 같은 대화에서 확인해요. 작성자와 운영팀만 볼 수 있어요.","requested":false},
     {"kind":"new","text":"운영팀이 답장하면 알림으로 알려 드려요.","requested":false}]',
   '2026-11-27 15:00:00+09'),
  ('다인캐 제작이 편해졌어요',
   '여러 인물이 나오는 작품을 만드는 제작자님들 의견을 받아 제작 한도와 로어북 기능을 크게 늘렸어요.',
   '[{"kind":"improve","text":"모든 템플릿에서 메인 프롬프트를 1만 자까지 쓸 수 있어요.","requested":true},
     {"kind":"improve","text":"로어북을 작품당 100개까지 만들 수 있어요. 답변마다 키워드가 맞은 항목을 기본 5개까지 추가 요금 없이 적용해요.","requested":true},
     {"kind":"new","text":"다인캐·시뮬레이션 작품에서 ''등장인물 카드''로 인물마다 이름·관계·말투를 정리해 넣을 수 있어요.","requested":true},
     {"kind":"new","text":"다른 곳에서 쓰던 로어북을 표·CSV·TSV·JSON으로 한 번에 가져오고, 제목·키워드·본문으로 찾을 수 있어요.","requested":true},
     {"kind":"improve","text":"채팅 테스트에서 이번 답변에 적용된 로어북과 한도 때문에 빠진 항목을 보여 줘요.","requested":false}]',
   '2026-11-27 16:00:00+09'),
  ('눈이 편한 라이트 테마를 열었어요',
   '어두운 화면을 오래 보면 눈이 피로하다는 의견을 받아 밝은 화면을 더했어요.',
   '[{"kind":"new","text":"화면 오른쪽 위 테마 버튼에서 라이트·다크·기기 설정을 고를 수 있어요. 고른 테마는 이 브라우저에 기억돼요.","requested":true}]',
   '2026-11-27 16:10:00+09'),
  ('작품을 고르고 바로 대화를 시작해요',
   '',
   '[{"kind":"improve","text":"작품을 고른 뒤 가입하면, 고른 장면의 대화방으로 바로 돌아가요.","requested":false},
     {"kind":"fix","text":"작은 화면에서도 크라운과 계정 메뉴가 함께 보여요.","requested":false}]',
   '2026-11-27 17:00:00+09')
) AS v(title, summary, items, published_at)
WHERE NOT EXISTS (SELECT 1 FROM dev_notes d WHERE d.title = v.title);

-- 개설 노트는 실행 시각으로 공개한다.
INSERT INTO dev_notes (title, summary, items, published, published_at)
SELECT '개발자 노트를 열었어요',
       '보내 주신 의견이 어떻게 반영되는지 이곳에 바로바로 적을게요.',
       '[{"kind":"new","text":"반영한 변경과 지금 살펴보고 있는 의견을 이 페이지에 공개해요.","requested":false},
         {"kind":"new","text":"피드백함으로 보내 주신 의견이 반영되면 알림으로 알려 드려요.","requested":false},
         {"kind":"new","text":"피드백함 목록에서 반영된 의견에 ''개발자 노트에 반영'' 표시가 붙어요.","requested":false}]'::jsonb,
       true, now()
WHERE NOT EXISTS (SELECT 1 FROM dev_notes WHERE title = '개발자 노트를 열었어요');

INSERT INTO dev_roadmap (title, description, status, requested, visible, sort_order)
SELECT v.title, v.description, 'reviewing', true, true, v.sort_order
FROM (VALUES
  ('여러 인물이 나오는 작품의 이미지를 인물별로 정리하기', '이미지를 등록할 때 인물을 지정하고, 인물별로 모아 보거나 이름으로 찾는 방법을 살펴보고 있어요.', 10),
  ('채팅에서 지금 말하는 인물의 이미지 보여 주기', '다인캐 대화에서 누가 말하고 있는지 이미지로 알 수 있게 하는 방법을 살펴보고 있어요.', 20),
  ('제작자가 직접 만드는 명령어(단축어)', '지금 있는 기본 단축어 말고, 작품마다 제작자가 명령어를 정해 두는 기능을 살펴보고 있어요.', 30),
  ('다인캐에서 세계관·인물 설정을 칸마다 따로 넣기', '인물이 많은 작품을 옮길 때 세계관과 인물마다 설정을 넣을 칸이 더 필요하다는 의견을 받아, 등장인물 카드에서 더 나아간 방법을 살펴보고 있어요.', 40),
  ('다른 플랫폼 작품을 옮기는 과정 더 쉽게 하기', '세계관·기존 서사를 어디에 넣을지 헷갈린다는 의견을 받아, 옮기기 안내와 도구를 살펴보고 있어요.', 50)
) AS v(title, description, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM dev_roadmap r WHERE r.title = v.title);

COMMIT;

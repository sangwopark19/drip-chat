-- 정식 오픈 전 운영 데이터 정리 2단계: 아른 오피셜 작품 19개 중 도재윤·차무겸·정은재를 남기고 15개 삭제.
-- 2026-12-10 KST 운영에서 이 파일 그대로 실행했다(결과: 공개 목록 24 → 11, admin_actions 15건). 다시 실행해도 결과가 같다.
-- 윤서하(운영자 숨김)는 지우지 않고 숨김만 유지한다(2026-12-10 결정): 이용자 대화방(메시지 90개)이 끊기지 않게 하려는 것이다.
-- 홈·추천의 관계 장르 선호 코드(커플링 없음 작품도 보이게, lib/pairing.ts pairingPreferenceOf, PR #132) 배포 뒤에 실행했다.
-- 그 코드 없이 실행하면 BL·HL·GL을 고른 사람의 홈에 작품이 장르마다 1개씩만 남는다
-- (제작자 작품 8개가 모두 커플링 없음이라 이전 코드의 장르 필터에 걸리지 않았다).
-- 1단계(가상 제작자 탈퇴 처리·아른 오피셜 좋아요/팔로우/댓글 삭제·배너·공지·쿠폰·홈 섹션 정리·대화/좋아요/댓글 수 다시 세기)는
-- 2026-12-09 15:43 KST 운영에서 실행했다(docs/DEPLOYMENT.md '운영 값 반영').
-- 대상이 예상과 다르면(새 공식 작품이 생겼거나, 남길 3개가 공개 상태가 아니거나, 윤서하가 숨김이 아니면) 아무것도 바꾸지 않고 멈춘다.
-- 삭제는 관리자 화면 삭제와 같은 status = 'deleted'(소프트 삭제)다. 이미지 파일은 저장소에 그대로 있고, 기존 대화방은 채팅 화면의 삭제 캐릭터 처리를 따른다
-- (지난 대화는 보이고 더 이어갈 수 없다. 실행 때 해당 방은 백도겸 2개·강하린 1개).
-- 실행 전 15개는 모두 status = 'published'였다(에코·강하린은 운영자 숨김 moderation = 'hidden'). 되돌리기:
--   update characters set status = 'published' where status = 'deleted' and id in (<아래 _remove의 15개 id>);
--   delete from admin_actions where note like '2026-12 정식 오픈 전 정리: 아른 오피셜%';

begin;

create temp table _keep (id uuid primary key) on commit drop;
insert into _keep values
  ('b7477666-7590-4566-9548-99a44d0c39f9'), -- 도재윤 (BL, 작가 장치 예시)
  ('eb2fa7a5-4b85-4185-be6e-48a56135ecdc'), -- 차무겸 (HL)
  ('5441c980-1ee3-46a8-a74f-74481a87a883'); -- 정은재 (GL)

create temp table _hold (id uuid primary key) on commit drop;
insert into _hold values ('6d1638d8-c807-4948-a20e-2fe2e5216a0e'); -- 윤서하 (숨김 유지, 지우지 않음)

create temp table _remove (id uuid primary key) on commit drop;
insert into _remove values
  ('03b83c2d-6fde-42a1-a24b-adcc0a72e396'), -- A-17 관제 AI '에코' (숨김)
  ('8f59c0ad-8293-4a0e-8d87-19d3b3bdeefe'), -- 강태희
  ('9222ad88-a5ab-4aa5-9f24-703c75244e83'), -- 강하린 (숨김)
  ('3a00d28b-acbd-4daf-b925-2c4b4999376b'), -- 권태주
  ('7f37708e-6afb-4259-bd61-234ce0649e6d'), -- 다미안 로이에르
  ('cf650623-1ac5-43da-84ee-9d5006dd03c1'), -- 도하린
  ('8da2aada-f64e-4c1f-a760-6631f52185d7'), -- 문세라
  ('5dd4c947-fe25-4016-9bc8-a27f687d63b4'), -- 백도겸
  ('aae9bbcc-2e37-4991-94da-d680d28a6eb5'), -- 백서린
  ('26347dfa-bf89-47c5-82b2-9e62e3f6e0f0'), -- 서이안
  ('b94fb6e3-c9c9-49d9-b480-93fd85154ee4'), -- 선우진
  ('47ffc2dd-33d4-4f86-8ca4-566ba8c7eb68'), -- 세라핀 노르드
  ('1de89e2d-a24b-4195-9bd7-857832216b52'), -- 세르반
  ('bffd82f8-39a7-417a-80ca-6ce04844180c'), -- 신주원
  ('9e6a10d5-c19d-4d75-9ec0-af1de24534d6'); -- 한결

-- 사전 확인: 대상이 예상과 다르면 아무것도 바꾸지 않고 멈춘다
do $$
declare official text := 'Es8wNZbHlR7pFiaiNtyoh5mpLGKRKWKr';
begin
  if (select count(*) from characters c join _remove r on r.id = c.id where c.creator_id = official and c.is_official) <> 15 then
    raise exception '삭제 대상 15개가 모두 아른 오피셜 공식 작품이 아니다';
  end if;
  if (select count(*) from characters c join _keep k on k.id = c.id where c.creator_id = official and c.status = 'published') <> 3 then
    raise exception '남길 3개가 공개 상태가 아니다';
  end if;
  if exists (select 1 from characters c where c.creator_id = official and c.status <> 'deleted'
             and c.id not in (select id from _keep) and c.id not in (select id from _remove)
             and c.id not in (select id from _hold)) then
    raise exception '목록에 없는 아른 오피셜 작품이 새로 생겼다';
  end if;
  if (select count(*) from characters c join _hold h on h.id = c.id where c.creator_id = official and c.moderation = 'hidden') <> 1 then
    raise exception '윤서하가 숨김 상태가 아니다';
  end if;
end $$;

-- 1) 공식 작품 15개 삭제 + 관리 기록
with done as (
  update characters set status = 'deleted'
  where id in (select id from _remove) and status <> 'deleted'
  returning id, name
)
insert into admin_actions (admin_id, target_type, target_id, action, note)
select null, 'character', id::text, '삭제', '2026-12 정식 오픈 전 정리: 아른 오피셜 공개 작품은 3개(도재윤·차무겸·정은재)만 남김, 윤서하는 숨김 유지 (' || name || ')'
from done;

commit;

-- 결과 (이 한 문장만 출력된다)
select json_build_object(
  'official_left', (select json_agg(name || ':' || moderation order by name) from characters where creator_id = 'Es8wNZbHlR7pFiaiNtyoh5mpLGKRKWKr' and status <> 'deleted'),
  'listed', (select count(*) from characters where status = 'published' and visibility = 'public' and review_status = 'approved' and moderation = 'ok'),
  'admin_actions', (select count(*) from admin_actions where note like '2026-12 정식 오픈 전 정리: 아른 오피셜%')
) as result;

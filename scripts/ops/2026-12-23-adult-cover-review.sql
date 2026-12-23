-- 심사 전이라 인증하지 않은 방문자에게 보이지 않던 19세 작품 2편의 표지를 승인한다(웹 홈과 상세에만 표시).
-- stamp는 작품 ID·제작자·제목·표지 주소로 만든 값이라, 그 사이 제목이나 표지가 바뀌었으면 승인해도 보이지 않는다.
-- 이미 심사한 작품은 덮어쓰지 않는다. 내리려면 관리자 → 공개 표지 심사에서 내리거나 아래 두 키를 지운다.
do $release$
declare
  added integer;
begin
  insert into public.app_settings (key, value, updated_at)
  select 'reviewedCover:' || c.id::text, jsonb_build_object('version', 1, 'stamp', v.stamp, 'intro', v.intro), now()
  from (values
    ('aa181d24-1c1a-458f-8e44-2a0befee1685'::uuid, '41e359c234e0b35e1241c5d969f8a0e4aa04f9df98531e0b42a0f10e73f72632',
      '5년 지기 친구이자 수영 국가대표 윤재성. 이번 종목은 수영이 아니라 연애다.'),
    ('ca91fea1-2c6e-48bb-ae54-c97838780bf8'::uuid, 'df9e6436fcbbd1b84b4805ee3bc855be080e3eefe80ad0b3442e263885ffebe1',
      '부모의 빚 대신 데릴사위가 된 서태건. 그의 앞에 처음으로 누군가가 서 주었다.')
  ) as v(id, stamp, intro)
  join public.characters c on c.id = v.id
  where c.is_adult and c.status = 'published' and c.visibility = 'public' and c.review_status = 'approved'
  on conflict (key) do nothing;
  get diagnostics added = row_count;
  raise notice '새로 승인한 표지: %편', added;
end
$release$;

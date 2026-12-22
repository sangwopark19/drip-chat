-- 크리스마스 선물 안내의 저장본 문구를 '들어오면 바로 받고 원하는 충전에 쓰는' 방식으로 바꾼다.
-- 자동 받기 코드를 승격한 뒤에 실행한다(먼저 실행하면 아직 되지 않는 동작을 안내하게 된다).
-- 저장본이 없으면 코드의 문구가 이미 나오므로 아무것도 바꾸지 않는다. 다시 실행해도 이력이 늘지 않는다.
-- 관리자가 문구를 따로 고쳤으면 덮어쓰지 않고 멈춘다. 일정·그림·연결 주소는 건드리지 않는다.
do $release$
declare
  current_event public.site_events%rowtype;
  next_data jsonb;
  changed_at timestamptz;
  old_summary constant text := '쿠폰 코드 AREUNXMAS를 등록하고 충전하시면, 충전하신 만큼 크라운을 한 번 더 드려요.';
  new_summary constant text := '이 페이지에서 쿠폰을 바로 받으세요. 원하는 충전에 한 번 쓰시면, 충전하신 만큼 크라운을 더 드려요.';
  old_label constant text := '쿠폰 등록하러 가기';
  new_label constant text := '쿠폰 받기';
  old_blocks constant jsonb := $json$[
  {
    "heading": "충전 2배 쿠폰",
    "lines": [
      "쿠폰 코드 AREUNXMAS를 등록하고 충전하시면, 충전하신 만큼 크라운을 한 번 더 드려요.",
      "예를 들어 1만 원을 충전하시면 2만 크라운이 들어와요."
    ]
  },
  {
    "heading": "알아 두세요",
    "lines": [
      "'크라운 충전'의 '리워드' 탭, '쿠폰 등록'에서 입력한 뒤 충전해 주세요.",
      "모든 충전 상품에 쓸 수 있어요. 더 드리는 크라운은 5만까지예요.",
      "상품에 붙은 보너스 대신 2배로 드려요.",
      "이메일 인증을 마친 계정에서 한 번 쓸 수 있어요.",
      "더 드린 크라운은 30일 동안 쓸 수 있어요. 결제를 모두 취소하시면 더 드린 크라운 가운데 남은 만큼은 돌려받아요."
    ]
  }
]$json$::jsonb;
  new_blocks constant jsonb := $json$[
  {
    "heading": "충전 2배 쿠폰",
    "lines": [
      "로그인하고 이 페이지에 들어오시면 쿠폰이 바로 들어와요. 코드를 입력하지 않으셔도 돼요.",
      "충전하실 때 이번 결제에 쓸지, 아껴 둘지 고르실 수 있어요.",
      "예를 들어 1만 원 충전에 쓰시면 2만 크라운이 들어와요."
    ]
  },
  {
    "heading": "알아 두세요",
    "lines": [
      "1월 3일까지 모든 충전 상품에 쓸 수 있어요. 더 드리는 크라운은 5만까지예요.",
      "상품에 붙은 보너스 대신 2배로 드려요.",
      "이메일 인증을 마친 계정에서 한 번 쓸 수 있어요. 자동 충전에는 쓰이지 않아요.",
      "더 드린 크라운은 30일 동안 쓸 수 있어요. 결제를 모두 취소하시면 더 드린 크라운 가운데 남은 만큼은 돌려받고, 쿠폰은 다시 드리지 않아요."
    ]
  }
]$json$::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('areun.site-events'));
  select * into current_event from public.site_events where slug = 'christmas-gift' for update;
  if not found then
    raise notice '저장본이 없어 바꿀 것이 없습니다';
    return;
  end if;
  if current_event.hidden or not coalesce(
    current_event.data->>'summary' in (old_summary, new_summary)
    and current_event.data->'blocks' in (old_blocks, new_blocks)
    and current_event.data#>>'{actions,0,href}' = '/store?coupon=AREUNXMAS'
    and current_event.data#>>'{actions,0,label}' in (old_label, new_label), false)
  then
    raise exception '크리스마스 선물 저장본의 문구가 예상과 달라 멈췄습니다. 관리자 화면에서 확인하세요';
  end if;
  next_data := current_event.data || jsonb_build_object('summary', new_summary, 'blocks', new_blocks);
  next_data := jsonb_set(next_data, '{actions,0,label}', to_jsonb(new_label));
  if next_data is distinct from current_event.data then
    changed_at := greatest(clock_timestamp(), current_event.updated_at + interval '1 millisecond');
    update public.site_events set data = next_data, updated_at = changed_at, updated_by = null where slug = current_event.slug;
    insert into public.site_event_revisions(slug, data, note, created_at)
      values (current_event.slug, next_data, '쿠폰 자동 받기와 선택 사용에 맞춘 문구', changed_at);
    insert into public.admin_actions(target_type, target_id, action, note)
      values ('event', current_event.slug, '이벤트 수정', '쿠폰 자동 받기와 선택 사용에 맞춘 문구');
  end if;
end
$release$;

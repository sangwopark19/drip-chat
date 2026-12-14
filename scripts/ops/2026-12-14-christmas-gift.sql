-- #169 운영 반영 후 #171 공개 전에 실행한다. 한 트랜잭션에서 처리하며 재실행해도 등록 수와 편집 이력은 유지된다.
-- 이벤트는 마지막 밀리초까지 포함하고 쿠폰은 종료 시각 미만까지 받는다. 날짜 기준은 한국 시간.
do $release$
declare
  current_event public.site_events%rowtype;
  next_data jsonb;
  changed_at timestamptz;
  start_iso constant text := '2026-12-13T15:00:00.000Z';
  end_iso constant text := '2027-01-03T14:59:59.999Z';
begin
  perform pg_advisory_xact_lock(hashtext('areun.site-events'));
  select * into current_event from public.site_events where slug = 'christmas-gift' for update;
  if found then
    -- 관리자가 따로 내렸거나 일정·버튼을 바꾼 경우 덮어쓰지 않는다.
    if current_event.hidden or not coalesce(
      current_event.data->>'slug' = 'christmas-gift'
      and current_event.data->>'listedFrom' in ('2026-12-23T15:00:00.000Z', start_iso)
      and current_event.data->>'startsAt' in ('2026-12-23T15:00:00.000Z', start_iso)
      and current_event.data->>'endsAt' in ('2027-01-03T14:59:59.000Z', end_iso)
      and current_event.data->>'periodLabel' in ('12월 24일(목) ~ 1월 3일(일)', '12월 14일(월) ~ 1월 3일(일)')
      and current_event.data#>>'{actions,0,href}' in ('/store?tab=rewards', '/store?coupon=AREUNXMAS')
      and current_event.data#>>'{actions,0,until}' in ('2027-01-03T14:59:59.000Z', end_iso), false)
    then
      raise exception '크리스마스 선물 저장본을 다시 확인하세요';
    end if;
    next_data := (current_event.data - 'unpublished') || jsonb_build_object(
      'listedFrom', start_iso, 'startsAt', start_iso, 'endsAt', end_iso, 'periodLabel', '12월 14일(월) ~ 1월 3일(일)');
    next_data := jsonb_set(next_data, '{actions,0,href}', '"/store?coupon=AREUNXMAS"');
    next_data := jsonb_set(next_data, '{actions,0,until}', to_jsonb(end_iso));
    if next_data is distinct from current_event.data then
      changed_at := greatest(clock_timestamp(), current_event.updated_at + interval '1 millisecond');
      update public.site_events set data = next_data, updated_at = changed_at, updated_by = null where slug = current_event.slug;
      insert into public.site_event_revisions(slug, data, note, created_at)
        values (current_event.slug, next_data, '#171 크리스마스 선물 공개 일정과 쿠폰 등록 링크 반영', changed_at);
      insert into public.admin_actions(target_type, target_id, action, note)
        values ('event', current_event.slug, '이벤트 수정', '#171 운영 반영');
    end if;
  end if;

  insert into public.coupons(code, title, kind, reward, max_bonus, bonus_expires_days, starts_at, ends_at, active)
    values ('AREUNXMAS', '크리스마스 선물', 'charge_double', 0, 50000, 30, start_iso::timestamptz, '2027-01-04 00:00:00+09', true)
    on conflict (code) do nothing;
  if not exists (
    select 1 from public.coupons where code = 'AREUNXMAS' and active and kind = 'charge_double' and reward = 0
      and max_bonus = 50000 and bonus_expires_days = 30 and max_redemptions is null
      and starts_at = start_iso::timestamptz and ends_at = '2027-01-04 00:00:00+09'::timestamptz
  ) then
    raise exception '기존 AREUNXMAS 쿠폰 조건이 달라 반영을 중단합니다';
  end if;
end
$release$;

-- 출석 보상 강화: 대화하면 출석, 28칸 누적 보너스, 출석한 날 정해진 모델의 무료 답변을 켠다.
-- 마이그레이션 0061과 코드를 승격한 뒤에 실행한다(이전 코드는 이 설정을 읽지 않거나 다르게 읽는다).
-- 누적 도장은 처음 실행한 날(한국 시간)부터 센다. 다시 실행해도 이미 정한 시작일은 바꾸지 않는다.
-- 끄려면 관리자 → 설정 → 리워드에서 스위치를 끄고 무료 답변 횟수를 0으로 둔다(코드 되돌리기 없이 바로 멈춘다).
do $release$
declare
  free_model constant text := 'openai-gpt-6-luna';
  today constant text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  started text;
begin
  if to_regclass('public.free_reply_uses') is null then
    raise exception '마이그레이션 0061이 아직 적용되지 않았습니다. 코드를 먼저 승격하세요.';
  end if;
  if not exists (select 1 from public.ai_models where id = free_model and enabled and cost > 0) then
    raise exception '무료 답변 모델(%)이 꺼져 있거나 기본 차감이 없습니다. 모델 설정을 먼저 확인하세요.', free_model;
  end if;
  select nullif(value #>> '{}', '') into started from public.app_settings where key = 'checkinAttendanceFrom';

  insert into public.app_settings (key, value, updated_at) values
    ('checkinAttendanceFrom', to_jsonb(coalesce(started, today)), now()),
    ('checkinAttendanceBonuses', to_jsonb('3:50, 5:50, 7:100, 14:200, 28:300'::text), now()),
    ('checkinAttendanceEnabled', 'true'::jsonb, now()),
    ('chatAttendanceEnabled', 'true'::jsonb, now()),
    ('attendanceFreeModel', to_jsonb(free_model), now()),
    ('attendanceFreeReplies', '6'::jsonb, now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
end
$release$;

-- 확인: 여섯 줄이 위 값과 같아야 한다.
select key, value from public.app_settings
where key in ('checkinAttendanceFrom', 'checkinAttendanceBonuses', 'checkinAttendanceEnabled', 'chatAttendanceEnabled', 'attendanceFreeModel', 'attendanceFreeReplies')
order by key;

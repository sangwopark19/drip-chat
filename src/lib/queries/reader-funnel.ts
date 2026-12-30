import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { analyticsScope } from "@/lib/analytics/audience";
import { affiliateVisit } from "@/lib/analytics/source";
import { AD_WORK, GUEST_LIMIT } from "@/lib/guest/scenes";
import { authLanding, communityVisit, externalTrialVisit, registeredCreative } from "./ad-attribution";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay } from "@/lib/points";
import type { SocialProvider } from "@/lib/social-auth-shared";

async function rows<T>(query: SQL): Promise<T[]> {
  const result: unknown = await db.execute(query);
  return Array.isArray(result) ? result : (result as { rows: T[] }).rows;
}

const time = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
const groups = sql`group by grouping sets ((), (source), (screen), (day))`;
const dimensions = sql`case when grouping(source) = 0 then 'source' when grouping(screen) = 0 then 'screen'
  when grouping(day) = 0 then 'day' else 'total' end as dimension, coalesce(source, screen, day, '전체') as label`;
type Group = { dimension: "total" | "source" | "screen" | "day"; label: string };

/** 세션 인증 또는 서버의 체험 이관 기록으로만 방문과 계정을 연결한다. 검색어·원문 경로·광고 클릭 ID를 반환하지 않는다. */
function visits(since: Date, until: Date, linkedOnly = false) {
  return sql`
    ${analyticsScope({ readers: true })},
    visits as (
      select s.id, s.visitor_id, s.user_id, s.started_at, s.landing_path,
        to_char(s.started_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as day,
        case s.device when 'mobile' then '휴대폰' when 'tablet' then '태블릿' else 'PC' end
          || case when s.os in ('iOS','Android') then ' · ' || s.os else '' end
          || case when s.browser ~ '(인앱|웹뷰| 앱)$' then ' · 인앱' else '' end as screen,
        ${authLanding} as auth_entry, ${affiliateVisit} as affiliate,
        s.landing_path = ${"/character/" + AD_WORK}
          and ((s.utm_medium='paid_social' and (${registeredCreative()})) or ${communityVisit}) as trial_entry,
        (s.utm_source <> '' and s.utm_medium <> '') or ${communityVisit} as tagged,
        case when s.utm_source = '' and s.utm_medium = '' then '유입 정보 없음'
          when ${communityVisit} then concat_ws(' · ', s.utm_source, '커뮤니티', nullif(s.utm_content, ''))
          when s.utm_source ~ '^[a-zA-Z][a-zA-Z0-9_-]{0,31}$' and s.utm_medium ~ '^[a-zA-Z][a-zA-Z0-9_-]{0,23}$'
          then concat_ws(' · ', s.utm_source, s.utm_medium,
            case when s.utm_campaign ~ '^[a-zA-Z][a-zA-Z0-9_-]{0,47}$' then s.utm_campaign end,
            case when s.utm_content ~ '^[a-zA-Z][a-zA-Z0-9_-]{0,39}$' then s.utm_content end,
            -- 매체에서 미리 정한 세트·지면 코드만 표시한다. 임의 검색어나 클릭 ID는 제외한다.
            case when s.utm_source='instagram' and s.utm_medium='paid_social'
              and s.utm_campaign='areun_ig_dec26' and s.utm_content in ('chae_reel_a','chae_reel_b')
              and s.utm_term in ('traffic','reach','traffic_reels','traffic_feed','traffic_other','reach_reels','reach_feed','reach_other')
              then s.utm_term end)
          else '미분류 유입' end as source
      from report_sessions s
      where s.started_at >= ${time(since)} - interval '24 hours' and s.started_at < ${time(until)}
        and s.consent and s.visitor_id is not null and ${externalTrialVisit}
        -- 가입 연결에는 로그인했거나 이관을 마친 방문만 필요하다. 익명 방문의 매체·기기 계산을 건너뛴다.
        ${linkedOnly ? sql`and (s.user_id is not null or s.id in (
          select session_id from ad_guest_trials where user_id is not null and imported_through < ${time(until)}
        ))` : sql``}
    )`;
}

export type Entry = Group & {
  browsers: number; interaction: number; input: number; send: number; suggested: number; failed: number;
  opening: number; promptSignup: number; promptLogin: number; codeCopied: number;
  suggestions: number; inputMs: number | null;
  reply: number; five: number; early: number; prompt: number;
  signup: number; google: number; kakao: number; apple: number; consent: number; completed: number;
  switched: number; resumed: number; login: number; automatic: number; passed: number; challenge: number; recovered: number;
  fresh: number; previous: number; shareCount: number; choices: number;
  expired: number; blocked: number; guestMs: number | null; pricing: number; genres: number;
};

/** 방문 브라우저. 한눈에 보기의 방문자처럼 틱톡 제휴 앱 방문은 뺀다. 이관 중 번호·실패 원문은 수집하지 않는다. */
function browserRows(since: Date, until: Date) {
  const count = (condition: SQL) => sql`count(distinct v.visitor_id) filter (where ${condition})::int`;
  const event = (key: string) => count(sql`name = ${key}`);
  return rows<Entry>(sql`
    with ${visits(since, until)}, stages as (
      select e.session_id, e.name, e.path, e.props->>'turn' as turn,
        e.props->>'membership' as membership, e.props->>'reason' as reason, e.props->>'suggested' as suggestion,
        e.props->>'target' as destination,
        case when e.props->>'ms' ~ '^[0-9]{1,6}$' then (e.props->>'ms')::int end as ms
      from analytics_events e where e.created_at >= ${time(since)} - interval '15 minutes'
        and e.created_at < ${time(until)} and e.type in ('event', 'pageview')
        and (e.name <> '' or e.path in ('/login','/signup','/pricing','/bl','/hl','/gl','/romance','/drip-only'))
    )
    select ${dimensions}, count(distinct v.visitor_id)::int as browsers,
      ${count(sql`name = 'reader_interaction' and path = v.landing_path`)} as interaction,
      ${event("guest_opening_visible")} as opening,
      ${event("guest_input_visible")} as input, ${event("guest_choices_visible")} as suggestions,
      round(percentile_cont(0.5) within group (order by ms) filter(where name='guest_input_visible'))::int as "inputMs",
      ${event("guest_first_send")} as send,
      ${count(sql`name = 'guest_first_send' and suggestion = 'true'`)} as suggested,
      ${event("guest_submit_error")} as failed,
      ${count(sql`name = 'guest_reply_visible' and turn = '1'`)} as reply,
      round(percentile_cont(0.5) within group (order by ms) filter (where name = 'guest_reply_visible' and turn = '1'))::int as "guestMs",
      ${count(sql`name = 'guest_reply_visible' and turn = ${String(GUEST_LIMIT)}`)} as five,
      ${event("guest_early_entry")} as early, ${event("guest_prompt_visible")} as prompt,
      ${count(sql`name = 'guest_auth_entry' and destination = 'signup'`)} as "promptSignup",
      ${count(sql`name = 'guest_auth_entry' and destination = 'login'`)} as "promptLogin",
      ${count(sql`path in ('/login','/signup')`)} as signup,
      ${event("auth_google_start")} as google, ${event("auth_kakao_start")} as kakao,
      ${event("auth_apple_start")} as apple, ${event("auth_social_consent")} as consent,
      ${event("auth_social_complete")} as completed,
      ${count(sql`name in ('auth_chrome_open','auth_kakao_chrome_open','auth_apple_chrome_open',
        'auth_safari_open','auth_apple_safari_open','auth_browser_copy')`)} as switched,
      ${count(sql`name in ('auth_google_resume','auth_kakao_resume','auth_apple_resume')`)} as resumed,
      ${event("guest_code_copy")} as "codeCopied", ${event("guest_join_start")} as login, ${event("guest_join_auto")} as automatic,
      ${event("guest_join_pass")} as passed,
      ${count(sql`name = 'guest_join_error' and reason = 'code'`)} as challenge,
      ${event("guest_join_code")} as recovered,
      ${count(sql`name in ('guest_join_code','guest_join_auto','guest_join_pass') and membership='new'`)} as fresh,
      ${count(sql`name in ('guest_join_code','guest_join_auto','guest_join_pass') and membership='existing'`)} as previous,
      count(*) filter(where name='scene_shared')::int as "shareCount", ${event("scene_choice")} as choices,
      ${count(sql`name = 'guest_join_error' and reason = 'expired'`)} as expired,
      ${count(sql`name = 'guest_join_error' and reason not in ('code','expired')`)} as blocked,
      ${count(sql`path = '/pricing'`)} as pricing,
      ${count(sql`path in ('/bl','/hl','/gl','/romance','/drip-only')`)} as genres
    from visits v left join stages e on e.session_id = v.id where v.started_at >= ${time(since)} and not v.affiliate
    ${groups} order by browsers desc, label
  `);
}

export type Cohort = Group & {
  members: number; linked: number; creators: number; transfer: number; early: number; transferSent: number;
  transferReply: number; sent: number; answered: number; five: number; own: number;
  ready24: number; reply24: number; five24: number; readyD1: number; activeD1: number; returned: number;
  ordered: number; buyers: number; firstNet: number; ready7: number; bought7: number; ready30: number; repeat30: number;
  used: number; spend: number; net: number; coupon: number; usd: number; unpriced: number;
  pricingReplies: number; genreReplies: number; linkedReply: number; shareReplies: number;
  priorCost: number; unpaidCost: number; firstCost: number; firstCalls: number; freeCost: number;
  makerStars: number; fanStars: number; unsettled: number;
  offered: number; selected: number; accepted: number; couponCost: number; invited: number;
};

/** 하나의 계정은 가입 직전 24시간의 마지막 연결 유입 한 곳에 고정한다. 후속 결제일의 유입으로 옮기지 않는다. */
export function readerCohortQuery(since: Date, until: Date) {
  const end = time(until);
  return sql`
    with ${visits(since, until, true)}, linked_visits as (
      select id, user_id from visits where user_id is not null
      union
      -- 인앱에서 시작해 외부 브라우저에서 가입하면 원래 방문의 user_id가 비어 있을 수 있다.
      select v.id, t.user_id from visits v join ad_guest_trials t on t.session_id = v.id
      where v.trial_entry and t.user_id is not null and t.imported_through < ${end}
        and (v.user_id is null or v.user_id=t.user_id)
    ), members as (
      select distinct on (u.id) u.id, u.created_at as joined, v.id as visit, v.started_at as landed,
        to_char(u.created_at at time zone 'Asia/Seoul','YYYY-MM-DD') as day,
        (u.created_at at time zone 'Asia/Seoul')::date as joined_day,
        coalesce(v.screen, '연결 없음') as screen,
        coalesce(v.source, case when u.signup_ref ~ '^w-[a-f0-9]{10}-(own|cross|home|card|link)$'
          then '공유 코드 · ' || u.signup_ref when u.signup_ref <> '' then '출처 코드만 있음' else '연결 없음' end) as source
      from "user" u left join (
        select l.user_id as linked_user, v.* from linked_visits l join visits v on v.id=l.id
      ) v on v.linked_user = u.id
        and v.started_at <= u.created_at and v.started_at > u.created_at - interval '24 hours'
      where u.created_at >= ${time(since)} and u.created_at < ${end} and u.role = 'user'
        and not exists(select 1 from internal_users i where i.id = u.id)
      order by u.id, v.tagged desc, v.auth_entry, v.started_at desc, v.id desc
    ), rooms as (
      select u.id, r.id as room_id, r.guest_turns, r.created_at,
        min(m.created_at) filter(where m.role = 'user') as sent,
        min(m.created_at) filter(where m.role = 'assistant') as answered,
        count(*) filter(where m.role = 'assistant' and m.created_at < u.joined + interval '24 hours') as answers,
        bool_or(m.role = 'assistant' and (m.created_at at time zone 'Asia/Seoul')::date = u.joined_day) as day0,
        bool_or(m.role = 'assistant' and (m.created_at at time zone 'Asia/Seoul')::date = u.joined_day + 1) as day1,
        c.creator_id = u.id as own
      from members u join chat_rooms r on not r.admin_test and r.user_id = u.id and r.created_at >= u.joined
        and r.created_at < least(u.joined + interval '24 hours', ${end})
      join characters c on c.id = r.character_id
      left join messages m on m.room_id = r.id and m.reader_submit is true and m.created_at >= r.created_at
        and m.created_at < least(u.joined + interval '48 hours', ${end})
      group by u.id, r.id, c.creator_id
    -- 아래 계정별 집계는 한 행씩 회원에 붙인다. 인라인되면 조인 순서에 따라
    -- 같은 전체 집계(특히 충전 제안의 이벤트·대화방 조인)를 회원마다 다시 계산할 수 있다.
    ), first_room as materialized (
      select distinct on (id) * from rooms where not own and (guest_turns > 0 or sent is not null or answered is not null)
      order by id, coalesce(guest_turns > 0, false) desc, case when guest_turns > 0 then created_at end, answered, sent, created_at, room_id
    ), engaged as materialized (
      select r.id, bool_or(r.own and r.answered < u.joined + interval '24 hours') as own,
        bool_or(not r.own and r.sent < u.joined + interval '24 hours') as sent,
        bool_or(not r.own and r.answers > 0) as answered
      from rooms r join members u on u.id = r.id group by r.id
    ), charges as (
      select o.user_id as id, o.id as oid, o.paid_at, o.amount - o.refunded_amount as net,
        row_number() over(partition by o.user_id order by o.paid_at, o.id) as num
      from orders o join members u on o.user_id = u.id
      where o.kind = 'charge' and o.provider in (${providers}) and not o.auto and o.status = 'paid'
        and o.paid_at >= u.joined and o.paid_at < ${end} and o.amount > o.refunded_amount
    ), awards as (
      select p.*,
        exists(select 1 from coupon_redemptions c where c.order_id = p.oid and c.user_id = p.id and c.used_at < ${end}) as coupon,
        exists(select 1 from point_lots l where l.reward_order_id = p.oid and l.user_id = p.id
          and l.kind='bonus' and l.source='referral' and l.created_at < ${end}) as invited,
        (select sum(t.amount) from star_transactions t where t.order_id=p.oid and t.type='fan' and t.created_at < ${end}) as fan
      from charges p
    ), revenue as (
      select p.id, min(p.paid_at) as purchased, min(p.paid_at) filter(where num = 2) as second_at,
        sum(p.net) filter(where num = 1) as first_net, sum(p.net) as net,
        bool_or(p.coupon) as coupon, bool_or(p.coupon and p.invited) as overlap, sum(p.fan) as fan
      from awards p group by p.id
    ), calls as (
      select u.id, a.usd_cost, a.charged_drips, a.created_at, a.ok and a.kind='chat' as success,
        row_number() over(partition by u.id, (a.ok and a.kind='chat') order by a.created_at, a.id) as n
      from members u join ai_usage a on not a.admin_test and a.user_id = u.id and a.created_at >= u.joined and a.created_at < ${end}
      join characters c on c.id = a.character_id and c.creator_id <> u.id where a.room_id is not null
    ), costs as materialized (
      select a.id, sum(a.usd_cost) as usd, count(*) filter(where a.usd_cost is null) as unpriced,
        sum(a.usd_cost) filter(where a.created_at < b.purchased) as prior_cost,
        sum(a.usd_cost) filter(where a.charged_drips=0) as free_cost,
        sum(a.usd_cost) filter(where a.n=1 and a.success) as first_cost,
        count(a.usd_cost) filter(where a.n=1 and a.success) as first_calls
      from calls a left join revenue b on b.id = a.id group by a.id
    ), settled_usage as (
      -- lib/creator.ts의 선차감일 귀속과 구형·신형 원장 분리 규칙을 따른다.
      select u.id, t.character_id,
        to_char(coalesce(t.chat_charged_at, t.created_at) at time zone 'Asia/Seoul','YYYY-MM-DD') as charged_day,
        greatest(-sum(t.amount - t.bonus_amount),0) as paid
      from members u join revenue b on b.id=u.id join point_transactions t on t.user_id=u.id
      join characters c on c.id=t.character_id and c.creator_id <> u.id
      where t.type in ('chat','length','refund') and coalesce(t.chat_charged_at,t.created_at) >= b.purchased
        and t.created_at < ${end} and not exists(select 1 from chat_charge_reservations h where h.transaction_id=t.id)
      group by u.id, t.character_id, charged_day, (t.chat_charge_id is null)
    ), allocation as materialized (
      -- 일별 작품 전체 적립을 사용량 비율로 안분한다. 계정별 실제 지급액으로 해석하지 않는다.
      select t.id, sum(t.paid) as spend, sum(t.paid) filter(where coalesce(e.paid_spent,0)=0) as unsettled,
        sum(t.paid * e.stars::numeric / nullif(e.paid_spent,0)) as maker
      from settled_usage t left join creator_earnings e on e.character_id=t.character_id and e.day=t.charged_day
        and e.created_at < ${end}
      group by t.id
    ), before_signup as materialized (
      select u.id, bool_or(e.path='/pricing') as pricing,
        bool_or(e.path in ('/bl','/hl','/gl','/romance','/drip-only')) as genres
      from members u join analytics_events e on e.session_id = u.visit and e.type = 'pageview' and e.created_at <= u.joined
      group by u.id
    ), offers as materialized (
      select u.id, bool_or(e.name='room_offer_visible') as offered, bool_or(e.name='room_product_select') as selected,
        bool_or(e.name='room_checkout_consent') as accepted
      from members u join report_sessions s on s.user_id = u.id and s.consent and s.visitor_id is not null
      join analytics_events e on e.session_id = s.id and e.type='event' and e.created_at >= u.joined and e.created_at < ${end}
      join chat_rooms r on not r.admin_test and r.user_id = u.id and e.path = '/chat/' || r.id::text
      join characters ch on ch.id=r.character_id and ch.creator_id <> u.id
      where e.name in ('room_offer_visible','room_product_select','room_checkout_consent') and e.props->>'test' is distinct from 'true'
      group by u.id
    ), measured as (
      select u.*, r.guest_turns, r.sent as room_sent, r.answers, r.day0, r.day1, a.own, a.sent, a.answered,
        o.offered, o.selected, o.accepted, b.overlap, b.fan, d.spend, d.unsettled, d.maker,
        v.pricing, v.genres, b.purchased, b.second_at, b.first_net, b.net, b.coupon,
        c.usd, c.unpriced, c.prior_cost, c.free_cost, c.first_calls, c.first_cost,
        exists(select 1 from characters ch where ch.creator_id = u.id) as creator,
        exists(select 1 from orders o where o.user_id = u.id and o.kind = 'charge' and not o.auto
          and o.provider in (${providers}) and o.created_at >= u.joined and o.created_at < ${end}) as ordered,
        u.joined + interval '24 hours' <= ${end} as mature24,
        u.joined_day + 2 <= (${end} at time zone 'Asia/Seoul')::date as mature_d1,
        u.joined + interval '168 hours' <= ${end} as mature7,
        b.purchased + interval '720 hours' <= ${end} as mature30
      from members u left join first_room r on r.id = u.id left join engaged a on a.id = u.id
      left join allocation d on d.id = u.id left join offers o on o.id = u.id left join revenue b on b.id = u.id left join costs c on c.id = u.id left join before_signup v on v.id = u.id
    )
    select ${dimensions}, count(*)::int as members, count(visit)::int as linked,
      count(*) filter(where creator)::int as creators, count(*) filter(where own)::int as own,
      count(*) filter(where guest_turns > 0)::int as transfer,
      count(*) filter(where guest_turns between 1 and ${GUEST_LIMIT - 1})::int as early,
      count(*) filter(where guest_turns > 0 and room_sent < joined + interval '24 hours')::int as "transferSent",
      count(*) filter(where guest_turns > 0 and answers > 0)::int as "transferReply",
      count(*) filter(where sent)::int as sent, count(*) filter(where answered)::int as answered,
      count(*) filter(where answers >= 5)::int as five, count(*) filter(where mature24)::int as "ready24",
      count(*) filter(where mature24 and answered)::int as "reply24",
      count(*) filter(where mature24 and answers >= 5)::int as "five24",
      count(*) filter(where mature_d1)::int as "readyD1", count(*) filter(where mature_d1 and day0)::int as "activeD1",
      count(*) filter(where mature_d1 and day0 and day1)::int as returned,
      count(*) filter(where ordered)::int as ordered, count(purchased)::int as buyers,
      coalesce(sum(first_net),0)::float8 as "firstNet", coalesce(sum(net),0)::float8 as net,
      count(*) filter(where mature7)::int as "ready7",
      count(*) filter(where mature7 and purchased < joined + interval '168 hours')::int as "bought7",
      count(*) filter(where mature30)::int as "ready30",
      count(*) filter(where mature30 and second_at < purchased + interval '720 hours')::int as "repeat30",
      count(*) filter(where coupon)::int as coupon, count(*) filter(where spend > 0)::int as used,
      coalesce(sum(spend),0)::float8 as spend, coalesce(sum(usd),0)::float8 as usd, coalesce(sum(unpriced),0)::int as unpriced,
      count(*) filter(where pricing and answered)::int as "pricingReplies",
      count(*) filter(where genres and answered)::int as "genreReplies",
      count(*) filter(where landed >= ${time(since)} and guest_turns > 0 and answers > 0)::int as "linkedReply",
      count(*) filter(where landed >= ${time(since)} and source like '% · scene_share · %' and answered)::int as "shareReplies",
      count(*) filter(where offered)::int as offered, count(*) filter(where selected)::int as selected,
      count(*) filter(where accepted)::int as accepted, coalesce(sum(usd) filter(where coupon),0)::float8 as "couponCost",
      count(*) filter(where overlap)::int as invited, coalesce(sum(prior_cost),0)::float8 as "priorCost",
      coalesce(sum(usd) filter(where purchased is null),0)::float8 as "unpaidCost",
      coalesce(sum(first_cost),0)::float8 as "firstCost", coalesce(sum(first_calls),0)::int as "firstCalls",
      coalesce(sum(free_cost),0)::float8 as "freeCost", coalesce(sum(maker),0)::float8 as "makerStars",
      coalesce(sum(fan),0)::float8 as "fanStars", coalesce(sum(unsettled),0)::float8 as unsettled
    from measured ${groups} order by members desc, label
  `;
}

export type RoomActions = {
  later: number; price: number; method: number; couponUnclear: number; freeOnly: number; pause: number;
  roomCouponVisible: number; roomVerify: number; roomAttempt: number; roomCouponError: number;
  storeCouponVisible: number; storeVerify: number; storeAttempt: number; storeCouponError: number;
  storeRegistered: number; storeProduct: number; storeConsent: number; storeVisible: number;
  storeReady: number; roomReady: number; linked: number; linkedVisible: number; linkedProduct: number;
  linkedConsent: number; linkedReady: number; linkedBack: number;
  storePrice: number; storeMethod: number; storeCouponUnclear: number; storeFree: number; storePause: number;
  low: number; empty: number; registered: number; afterOffer: number; ordersAfterOffer: number; testOffer: number; insufficient: number; offer: number; product: number; minimum: number; consent: number;
  freeShown: number; freeSelected: number; afterFree: number;
  closed: number; closeCoupon: number; closeConsent: number; closeReady: number; closeError: number;
  attended: number; afterAttendance: number; success: number; cancel: number; failure: number;
  firstText: number | null; finished: number | null; displayed: number;
  transferred: number; returnedMembers: number; existingReply: number;
};

/** 기존 회원도 포함한다. 클라이언트가 전송한 경로와 실제 방 소유자가 다르면 제외한다. */
async function roomActions(since: Date, until: Date) {
  const start = time(since);
  const end = time(until);
  const accounts = (condition: SQL) => sql`count(distinct uid) filter(where ${condition})::int`;
  const event = (name: string) => accounts(sql`name = ${name}`);
  const reason = (key: string) => accounts(sql`name='room_defer_reason' and reason=${key}`);
  const storeReason = (key: string) => accounts(sql`name='store_defer_reason' and reason=${key}`);
  // 확인 창은 대화방과 상점이 함께 쓴다. 닫은 단계는 두 곳을 합쳐 센다.
  const closed = (step?: string) => accounts(sql`name in ('room_checkout_close','store_checkout_close')${step ? sql` and step=${step}` : sql``}`);
  const answeredAfter = (name: string) => accounts(sql`name=${name} and exists(select 1 from messages m where m.room_id = rid
        and m.reader_submit is true and m.role='assistant' and m.created_at >= events.created_at and m.created_at < ${end})`);
  const linked = (key: string) => accounts(sql`name=${key} and from_room`);
  const [actions] = await rows<RoomActions>(sql`
    with ${analyticsScope({ readers: true })}, readers as (
      select r.id as rid, r.user_id as uid, r.created_at, r.guest_turns, u.created_at as joined
      from chat_rooms r join characters c on not r.admin_test and r.character_id = c.id and c.creator_id <> r.user_id
      join "user" u on u.id = r.user_id and u.role = 'user'
      where not exists (select 1 from internal_users i where i.id = r.user_id)
    ), transfers as (
      select *, exists(select 1 from messages m where m.room_id = rid and m.reader_submit is true and m.role = 'assistant'
        and m.created_at >= r.created_at and m.created_at < ${end}) as replied
      from readers r where guest_turns > 0 and r.created_at >= ${start} and r.created_at < ${end}
    ), events as (
      select r.uid, r.rid, case when e.props->>'test'='true' then 'test_' || e.name else e.name end as name,
        e.created_at, e.props->>'reason' as reason, e.props->>'empty' as empty_balance, e.props->>'amount' as amount, e.props->>'outcome' as outcome,
        e.props->>'step' as step,
        case when e.props->>'ms' ~ '^[0-9]{1,6}$' then (e.props->>'ms')::int end as ms, false as from_room
      from analytics_events e join report_sessions s on s.id = e.session_id and s.consent and s.visitor_id is not null
      join readers r on r.uid = s.user_id and e.path = '/chat/' || r.rid::text
      where e.created_at >= ${start} and e.created_at < ${end} and e.type = 'event'
        and (e.name like 'room_%' or e.name in ('reader_first_text','reader_answer_visible'))
      union all
      select s.user_id, null::uuid, e.name, e.created_at, e.props->>'reason', null, null, null, e.props->>'step', null::int, e.props->>'fromRoom'='true'
      from analytics_events e join report_sessions s on s.id=e.session_id
      where e.created_at >= ${start} and e.created_at < ${end} and e.path='/store'
        and s.consent and s.visitor_id is not null and s.user_id is not null
        and e.type='event' and e.props->>'test' is distinct from 'true'
        and e.name in ('store_coupon_visible','store_coupon_verify','store_coupon_attempt','store_coupon_error',
                       'store_coupon_registered','store_product_select','store_checkout_consent','store_checkout_close','store_order_ready',
                       'store_offer_visible','store_room_ready','store_room_back','store_defer_reason')
    )
    select ${accounts(sql`name='room_low' and empty_balance='true'`)} as empty,
      ${event("room_offer_later")} as later, ${reason("price")} as price, ${reason("method")} as method,
      ${reason("coupon")} as "couponUnclear", ${reason("free")} as "freeOnly", ${reason("break")} as pause,
      ${event("room_coupon_visible")} as "roomCouponVisible", ${event("room_coupon_verify")} as "roomVerify",
      ${event("room_coupon_attempt")} as "roomAttempt", ${event("room_coupon_error")} as "roomCouponError",
      ${event("store_coupon_visible")} as "storeCouponVisible", ${event("store_coupon_verify")} as "storeVerify",
      ${event("store_coupon_attempt")} as "storeAttempt", ${event("store_coupon_error")} as "storeCouponError",
      ${event("store_coupon_registered")} as "storeRegistered", ${event("store_product_select")} as "storeProduct",
      ${event("store_checkout_consent")} as "storeConsent", ${event("store_offer_visible")} as "storeVisible",
      ${event("store_order_ready")} as "storeReady", ${event("room_order_ready")} as "roomReady",
      ${event("store_room_ready")} as linked, ${linked("store_offer_visible")} as "linkedVisible",
      ${linked("store_product_select")} as "linkedProduct", ${linked("store_checkout_consent")} as "linkedConsent",
      ${linked("store_order_ready")} as "linkedReady", ${event("store_room_back")} as "linkedBack",
      ${storeReason("price")} as "storePrice", ${storeReason("method")} as "storeMethod",
      ${storeReason("coupon")} as "storeCouponUnclear", ${storeReason("free")} as "storeFree", ${storeReason("break")} as "storePause",
      ${event("room_coupon_registered")} as registered, ${event("test_room_offer_visible")} as "testOffer",
      ${accounts(sql`name='room_offer_visible' and exists(select 1 from events choice where choice.uid=events.uid
        and choice.rid=events.rid and choice.name='room_product_select' and choice.created_at >= events.created_at)`)} as "afterOffer",
      ${accounts(sql`name='room_offer_visible' and exists(select 1 from orders o where o.user_id=events.uid
        and o.room_id=events.rid and o.kind='charge' and not o.auto and o.provider in (${providers})
        and o.created_at >= events.created_at and o.created_at < ${end})`)} as "ordersAfterOffer",
      ${event("room_low")} as low, ${event("room_insufficient")} as insufficient, ${event("room_offer_visible")} as offer,
      ${event("room_product_select")} as product, ${accounts(sql`name='room_product_select' and amount='1000'`)} as minimum,
      ${event("room_checkout_consent")} as consent, ${event("room_attendance")} as attended,
      ${answeredAfter("room_attendance")} as "afterAttendance",
      ${event("room_free_visible")} as "freeShown", ${event("room_free_select")} as "freeSelected",
      ${answeredAfter("room_free_select")} as "afterFree",
      ${closed()} as closed, ${closed("coupon")} as "closeCoupon", ${closed("consent")} as "closeConsent",
      ${closed("ready")} as "closeReady", ${closed("error")} as "closeError",
      ${accounts(sql`name='room_checkout_return' and outcome='success'`)} as success,
      ${accounts(sql`name='room_checkout_return' and outcome='cancel'`)} as cancel,
      ${accounts(sql`name='room_checkout_return' and outcome='fail'`)} as failure,
      round(percentile_cont(0.5) within group (order by ms) filter(where name='reader_first_text'))::int as "firstText",
      round(percentile_cont(0.5) within group (order by ms) filter(where name='reader_answer_visible'))::int as finished,
      count(*) filter(where name='reader_answer_visible')::int as displayed,
      (select count(distinct uid)::int from transfers) as transferred,
      (select count(distinct uid)::int from transfers where created_at >= joined + interval '24 hours') as "returnedMembers",
      (select count(distinct uid)::int from transfers where created_at >= joined + interval '24 hours' and replied) as "existingReply"
    from events
  `);
  return actions;
}

export type Commerce = {
  orders: number; ordered: number; pending: number; failed: number; canceled: number; paid: number;
  net: number; refunds: number; buyers: number; tests: number; roomOrders: number; roomUsers: number;
  roomPaid: number; roomBuyers: number; observed: number; resumed: number; used: number;
  guestCalls: number; guestCost: number; guestUnknown: number;
};

/** 주문 기준과 사람 기준을 분리한다. 승인 직후 10분 지표는 관찰 시간이 끝난 첫 방 충전 주문만 쓴다. */
async function commerce(since: Date, until: Date) {
  const start = time(since);
  const end = time(until);
  const [data] = await rows<Commerce>(sql`
    with ${analyticsScope({ readers: true })}, attempts as (
      select o.id, o.user_id, o.status, o.paid_at, o.refunded_amount, o.amount, r.id as room,
        o.provider in (${providers}) as real,
        o.provider in (${providers}) and o.status='paid' and o.amount > o.refunded_amount
          and o.paid_at is not null and o.paid_at < ${end} as valid
      from orders o join "user" u on u.id = o.user_id and u.role = 'user'
      left join chat_rooms r on not r.admin_test and r.id = o.room_id and r.user_id = o.user_id
      left join characters c on c.id = r.character_id
      where o.kind='charge' and not o.auto and o.created_at >= ${start} and o.created_at < ${end}
        and not exists(select 1 from internal_users i where i.id = o.user_id)
        and (o.room_id is null or c.creator_id <> o.user_id)
    ), first_paid as (
      select distinct on (user_id) user_id, room, paid_at from attempts
      where valid and room is not null order by user_id, paid_at, id
    ), guest_cost as (
      select usd_cost from ai_usage where note = 'guest' and user_id is null
        and kind = 'chat' and created_at >= ${start} and created_at < ${end}
    )
    select count(*) filter(where real)::int as orders, count(distinct user_id) filter(where real)::int as ordered,
      count(*) filter(where real and status='pending')::int as pending,
      count(*) filter(where real and status='failed')::int as failed,
      count(*) filter(where real and status='canceled')::int as canceled,
      count(*) filter(where valid)::int as paid,
      coalesce(sum(amount-refunded_amount) filter(where valid),0)::float8 as net,
      coalesce(sum(refunded_amount) filter(where real),0)::float8 as refunds,
      count(distinct user_id) filter(where valid)::int as buyers,
      count(*) filter(where not real)::int as tests,
      count(*) filter(where real and room is not null)::int as "roomOrders",
      count(distinct user_id) filter(where real and room is not null)::int as "roomUsers",
      count(*) filter(where valid and room is not null)::int as "roomPaid",
      count(distinct user_id) filter(where valid and room is not null)::int as "roomBuyers",
      (select count(*)::int from first_paid where paid_at + interval '10 minutes' <= ${end}) as observed,
      (select count(*)::int from first_paid p where paid_at + interval '10 minutes' <= ${end}
        and exists(select 1 from messages m where m.room_id=p.room and m.reader_submit is true and m.role='assistant'
          and m.created_at >= p.paid_at and m.created_at < p.paid_at + interval '10 minutes')) as resumed,
      (select count(*)::int from first_paid p where exists(select 1 from ai_usage a
        where a.user_id=p.user_id and a.room_id=p.room and a.ok and a.paid_drips>0 and a.kind in ('chat','regenerate')
          and a.created_at >= p.paid_at and a.created_at < ${end})) as used,
      (select count(*)::int from guest_cost) as "guestCalls",
      (select coalesce(sum(usd_cost),0)::float8 from guest_cost) as "guestCost",
      (select count(*)::int from guest_cost where usd_cost is null) as "guestUnknown"
    from attempts
  `);
  return data;
}

export type Callback = { provider: SocialProvider; device: string; total: number; session: number; consent: number; denied: number; state: number; errors: number };

/** 호출하는 서버 화면에서 requireAdmin()을 먼저 수행한다. since는 한국 날짜의 자정이다. */
export async function readerFunnel(since: Date, until = new Date()) {
  const [entries, cohorts, actions, sales, callbacks] = await Promise.all([
    browserRows(since, until), rows<Cohort>(readerCohortQuery(since, until)), roomActions(since, until), commerce(since, until),
    rows<Callback>(sql`
      select provider, device, sum(total)::int as total,
        coalesce(sum(total) filter(where outcome='session'),0)::int as session,
        coalesce(sum(total) filter(where outcome='consent'),0)::int as consent,
        coalesce(sum(total) filter(where outcome='denied'),0)::int as denied,
        coalesce(sum(total) filter(where outcome='state'),0)::int as state,
        coalesce(sum(total) filter(where outcome in ('provider_error','server_error','other')),0)::int as errors
      from social_callback_counts where day between ${kstDay(since)} and ${kstDay(until)}
      group by provider, device order by provider, device`),
  ]);
  return { entries, cohorts, actions, sales, callbacks };
}

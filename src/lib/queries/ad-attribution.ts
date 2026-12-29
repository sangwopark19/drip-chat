import "server-only";
import { sql } from "drizzle-orm";
import { BROWSER_SWITCH, TIKTOK_ONLY, TIKTOK_ONLY_SWITCH } from "@/lib/ad-home";
import { CREATIVES, creativeKeys } from "@/lib/ads/creatives";
import { COMMUNITY_SOURCES } from "@/lib/community-entry";
import { analyticsScope } from "@/lib/analytics/audience";
import { AD_WORK } from "@/lib/guest/scenes";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";

// 광고 전환과 독자 전환 모두 방문 별칭 s를 쓴다. 인증 복귀는 원래 광고 방문보다 뒤로 둔다.
export const authLanding = sql`s.landing_path in ('/login','/signup')`;
// 다른 브라우저에서 내부 계정으로 이관하면 원래 익명 방문의 회원 ID가 비어 있을 수 있다.
export const externalTrialVisit = sql`not exists (
  select 1 from ad_guest_trials t join internal_users i on i.id = t.user_id where t.session_id = s.id
)`;

/** analytics_sessions의 별칭은 s. 다른 캠페인이 같은 소재 코드를 붙여도 섞지 않는다. */
export function registeredCreative() {
  return sql.join(creativeKeys.map(key => {
    const c = CREATIVES[key];
    return sql`(s.utm_source = ${c.source} and s.utm_campaign = ${c.campaign} and s.utm_content = ${key})`;
  }), sql` or `);
}

/** 등록한 커뮤니티 글의 방문. 매체 유형이 비어 있어 광고 보고서에는 들어가지 않는다. 브라우저 전환 표식만 함께 받는다. */
export const communityVisit = sql`(s.utm_source in (${sql.join(COMMUNITY_SOURCES.map(source => sql`${source}`), sql`,`)})
  and s.utm_medium = '' and s.utm_campaign = '' and s.utm_term = '' and s.utm_content in ('', ${BROWSER_SWITCH}))`;

/**
 * 광고 보고서가 공유하는 방문, 가입, 주문 귀속. 인증 또는 서버가 확인한 체험 이관으로만 계정을 연결한다.
 * 인증 화면은 광고 표식이 다시 붙어도 실제 광고 방문보다 우선하지 않는다. 실제 방문이 없는 경우
 * 매체 요약과 캠페인 표에 인증 경로가 남는다. 등록 소재의 성과는 해당 작품 방문에만 부여한다.
 * 가입과 주문마다 따로 24시간을 적용하고 첫 주문 순서는 조회 기간 밖의 유효 충전까지 포함한다.
 */
export function adAttribution(since: Date) {
  const hasCreative = registeredCreative();
  const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
  // 기간을 자르기 전에 귀속을 정한다. 어제 작품 방문 후 오늘 인증한 계정이 '오늘'로 옮겨 가지 않게 한다.
  const start = sql`${since.toISOString()}::timestamptz`;
  return sql`
    ${analyticsScope({ readers: true })}, candidates as (
      select s.id, s.visitor_id, s.user_id, s.started_at, s.landing_path,
        s.utm_source as source, s.utm_campaign as campaign,
        ${authLanding} as auth_entry,
        case when ${hasCreative} then s.utm_content else '' end as creative,
        (s.utm_source = 'tiktok' and s.utm_campaign = 'xmas26_carousel'
          and s.utm_content in (${TIKTOK_ONLY}, ${TIKTOK_ONLY_SWITCH})) as tiktok_only,
        case
          when s.landing_path in ('/login', '/signup') and (s.utm_content in (${BROWSER_SWITCH}, ${TIKTOK_ONLY_SWITCH})
            or ((${hasCreative}) and s.utm_term = ${BROWSER_SWITCH})) then '브라우저 전환 링크'
          when s.utm_source <> 'tiktok' then ''
          when s.referrer_host = 'pangleglobal.com' or s.referrer_host like '%.pangleglobal.com' then '제휴 앱'
          when s.referrer_host = 'tiktok.com' or s.referrer_host like '%.tiktok.com' then '틱톡'
          else '출처 미확인'
        end as placement
      from report_sessions s
      where s.started_at >= ${start} - interval '24 hours' and s.started_at <= now()
        and s.utm_medium = 'paid_social' and s.utm_source <> '' and s.utm_campaign <> ''
        and s.consent and s.visitor_id is not null
        and ${externalTrialVisit}
    ), visits as (
      select * from candidates where started_at >= ${start}
    ), linked as (
      select id, user_id from candidates where user_id is not null
      union
      select t.session_id, t.user_id from ad_guest_trials t join candidates v on v.id = t.session_id
      where t.user_id is not null and (v.user_id is null or v.user_id = t.user_id)
        and v.creative <> '' and v.landing_path = ${"/character/" + AD_WORK}
    ), touches as (
      select v.id, v.auth_entry, v.started_at,
        case when v.landing_path = ${"/character/" + AD_WORK} then nullif(v.creative, '') end as creative,
        u.id as uid, u.created_at as joined_at
      from linked l join candidates v on v.id = l.id join "user" u on u.id = l.user_id
      where u.role = 'user'
    ), signup_visits as (
      select distinct on (uid) * from touches
      where joined_at >= started_at and joined_at < started_at + interval '24 hours'
      order by uid, auth_entry, started_at desc, id desc
    ), acquired as (
      select * from signup_visits where started_at >= ${start}
    ), payments as (
      select o.id, o.user_id, o.paid_at, o.amount - o.refunded_amount as net,
        row_number() over(partition by o.user_id order by o.paid_at, o.id) as seq
      from orders o where o.user_id in (select uid from touches)
        and o.kind = 'charge' and o.status = 'paid' and not o.auto
        and o.paid_at is not null and o.provider in (${providers}) and o.amount > o.refunded_amount
    ), order_visits as (
      select distinct on (p.id) p.id as order_id, t.id as visit_id, t.creative, p.user_id, p.net, p.seq, p.paid_at
      from payments p join touches t on p.user_id = t.uid
      where p.paid_at >= t.joined_at and p.paid_at >= t.started_at and p.paid_at < t.started_at + interval '24 hours'
      order by p.id, t.auth_entry, t.started_at desc, t.id desc
    ), attributed as (
      select * from order_visits where visit_id in (select id from visits)
    )
  `;
}

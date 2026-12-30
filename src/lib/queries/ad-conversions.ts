import "server-only";
import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { Creative } from "@/lib/ads/creatives";
import { SOCIAL_STEP_NAMES, type SOCIAL_STEPS } from "@/lib/analytics/social-steps";
import { adAttribution } from "./ad-attribution";

// 독자 전환 보고서도 같은 등록 조건을 사용한다.
export { registeredCreative } from "./ad-attribution";

export type AdRow = {
  source: string;
  campaign: string;
  placement: string;
  creative: Creative | "";
  tiktokOnly: boolean;
  steps: Partial<Record<keyof typeof SOCIAL_STEPS, number>>;
  landing: string;
  sessions: number;
  browsers: number;
  continued: number;
  recovered: number;
  detail: number;
  cardView: number;
  chatClick: number;
  giftClick: number;
  login: number;
  loginForm: number;
  signupPage: number;
  emailAttempt: number;
  googleStart: number;
  kakaoStart: number;
  consentPage: number;
  authError: number;
  browserGuide: number;
  chromeOpen: number;
  copied: number;
  signups: number;
  chatted: number;
  matureSignups: number;
  matureChats: number;
  payers: number;
  couponPayers: number;
  amount: number;
};

/**
 * 관리자 전용. 방문 행동은 브라우저, 실제 전환은 계정·주문 기준이다.
 * 가입과 충전을 각각 직전 24시간 내 마지막으로 연결된 유료 방문 한 곳에만 붙인다.
 * 같은 브라우저를 쓴 다른 계정의 행동을 짐작해서 합치지 않는다.
 */
export async function adConversions(since: Date) {
  await connection();
  const stepNames = sql.join(SOCIAL_STEP_NAMES.map((name) => sql`${name}`), sql`,`);
  const result: unknown = await db.execute(sql`
    with ${adAttribution(since)}, actions as (
      select v.id,
        bool_or(e.type = 'event' and e.name = 'ad_home_recovery') as recovered,
        bool_or(e.type = 'pageview' and e.path <> v.landing_path and e.path <> '/') or
          (bool_or(e.type = 'pageview' and e.path <> v.landing_path and e.path = '/') and
           (not bool_or(e.type = 'event' and e.name = 'ad_home_recovery') or
            max(e.created_at) filter(where e.type = 'pageview' and e.path = v.landing_path) >
            min(e.created_at) filter(where e.type = 'pageview' and e.path = '/'))) as continued,
        bool_or(e.type = 'pageview' and e.path like '/character/%') as detail,
        bool_or(e.type = 'pageview' and e.path = '/login') as login,
        bool_or(e.type = 'event' and e.name = 'auth_login_form') as login_form,
        bool_or(e.type = 'pageview' and e.path = '/signup') as signup_page,
        bool_or(e.type = 'event' and e.name = 'ad_home_view') as card_view,
        bool_or(e.type = 'event' and e.name = 'ad_home_chat') as chat_click,
        bool_or((e.type = 'event' and e.name = 'ad_gift_coupon') or
          (e.type = 'click' and e.path = '/events/christmas-gift' and e.props->>'tx' = '쿠폰 등록하러 가기')) as gift_click,
        bool_or(e.type = 'event' and e.name = 'auth_email_attempt') as email_attempt,
        bool_or((e.type = 'event' and e.name = 'auth_google_start') or
          (e.type = 'click' and e.path in ('/signup','/login') and e.props->>'tx' = 'Google로 계속하기')) as google_start,
        bool_or(e.type = 'event' and e.name = 'auth_kakao_start') as kakao_start,
        bool_or(e.type = 'event' and e.name = 'auth_social_consent') as consent_page,
        bool_or(e.type = 'event' and e.name in ('auth_email_error','auth_social_error')) as auth_error,
        bool_or(e.type = 'event' and e.name = 'auth_browser_guide') as browser_guide,
        bool_or(e.type = 'event' and e.name = 'auth_chrome_open') as chrome_open,
        bool_or(e.type = 'event' and e.name = 'auth_browser_copy') as copied
      from visits v join analytics_events e on e.session_id = v.id
      group by v.id
    ), steps as (
      select source, campaign, creative, placement, landing_path, tiktok_only, jsonb_object_agg(name, browsers) as counts
      from (
        select v.source, v.campaign, v.creative, v.placement, v.landing_path, v.tiktok_only, e.name,
          count(distinct v.visitor_id)::int as browsers
        from visits v join analytics_events e on e.session_id = v.id
        where e.type = 'event' and e.name in (${stepNames})
        group by v.source, v.campaign, v.creative, v.placement, v.landing_path, v.tiktok_only, e.name
      ) stage_counts
      group by source, campaign, creative, placement, landing_path, tiktok_only
    ), members as (
      select a.id, a.uid, a.joined_at <= now() - interval '24 hours' as mature, exists (
        select 1 from chat_rooms r join messages m on not r.admin_test and m.room_id = r.id
        where r.user_id = a.uid and m.role = 'user' and m.created_at >= r.created_at
          and m.created_at >= a.joined_at and m.created_at < a.joined_at + interval '24 hours'
      ) as chatted from acquired a
    ), charges as (
      select a.visit_id as id, a.user_id as uid, sum(a.net) as amount, bool_or(exists (
        select 1 from coupon_redemptions c where c.order_id = a.order_id and c.used_at is not null
      )) as used_coupon
      from attributed a group by a.visit_id, a.user_id
    ), conversions as (
      -- 한 방문에 여러 계정의 확인된 이관이 있어도 가입과 결제액을 서로 곱하지 않는다.
      select id, uid, m.mature, m.chatted, m.uid is not null as joined, c.amount, c.used_coupon
      from members m full join charges c using (id, uid)
    )
    select v.source, v.campaign, v.creative, v.placement, v.landing_path as landing, v.tiktok_only as "tiktokOnly",
      coalesce(st.counts, '{}'::jsonb) as steps,
      count(distinct v.id)::int as sessions, count(distinct v.visitor_id)::int as browsers,
      count(distinct v.visitor_id) filter(where a.recovered)::int as recovered,
      count(distinct v.visitor_id) filter(where a.continued)::int as continued,
      count(distinct v.visitor_id) filter(where a.detail)::int as detail,
      count(distinct v.visitor_id) filter(where a.card_view)::int as "cardView",
      count(distinct v.visitor_id) filter(where a.chat_click)::int as "chatClick",
      count(distinct v.visitor_id) filter(where a.gift_click)::int as "giftClick",
      count(distinct v.visitor_id) filter(where a.login)::int as login,
      count(distinct v.visitor_id) filter(where a.login_form)::int as "loginForm",
      count(distinct v.visitor_id) filter(where a.signup_page)::int as "signupPage",
      count(distinct v.visitor_id) filter(where a.email_attempt)::int as "emailAttempt",
      count(distinct v.visitor_id) filter(where a.google_start)::int as "googleStart",
      count(distinct v.visitor_id) filter(where a.kakao_start)::int as "kakaoStart",
      count(distinct v.visitor_id) filter(where a.consent_page)::int as "consentPage",
      count(distinct v.visitor_id) filter(where a.auth_error)::int as "authError",
      count(distinct v.visitor_id) filter(where a.browser_guide)::int as "browserGuide",
      count(distinct v.visitor_id) filter(where a.chrome_open)::int as "chromeOpen",
      count(distinct v.visitor_id) filter(where a.copied)::int as copied,
      count(*) filter(where c.mature)::int as "matureSignups",
      count(*) filter(where c.mature and c.chatted)::int as "matureChats",
      count(*) filter(where c.joined)::int as signups, count(*) filter(where c.chatted)::int as chatted,
      count(distinct c.uid) filter(where c.amount > 0)::int as payers,
      count(distinct c.uid) filter(where c.used_coupon)::int as "couponPayers",
      coalesce(sum(c.amount), 0)::float8 as amount
    from visits v left join actions a on v.id = a.id left join conversions c on v.id = c.id
    left join steps st using (source, campaign, creative, placement, landing_path, tiktok_only)
    group by v.source, v.campaign, v.creative, v.placement, v.landing_path, v.tiktok_only, st.counts
    order by browsers desc, v.source, v.campaign, v.creative, v.placement, v.landing_path, v.tiktok_only
    limit 50
  `);
  return (Array.isArray(result) ? result : (result as { rows: AdRow[] }).rows) as AdRow[];
}

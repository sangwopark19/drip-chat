import "server-only";
import { isIP } from "node:net";
import { sql } from "drizzle-orm";
import { tossReviewHash } from "@/lib/toss-review";

function entries(value: string | undefined) {
  return (value ?? "").split(",").map((v) => v.trim()).filter(Boolean);
}

function officeIps() {
  return entries(process.env.ANALYTICS_INTERNAL_IPS).filter((ip) => isIP(ip));
}

export function isOfficeIp(ip: string) {
  return officeIps().includes(ip);
}

const values = (list: string[]) => sql.join(list.map((value) => sql`${value}`), sql`, `);

/** 권한·관리 이력·심사 계정으로 확인할 수 있는 대상. 방문 분석의 추가 제외 목록과 사내망은 별도로 적용한다. */
export function accountExclusions(readers: boolean, extraIds: string[] = []) {
  const ids = [...extraIds];
  if (readers) {
    const reviews = JSON.parse(process.env.MOBILE_REVIEW_USER_IDS || "[]");
    if (Array.isArray(reviews)) ids.push(...reviews.filter(id => typeof id === "string"));
  }
  return sql`
      select id from "user" where role = 'admin'
        ${ids.length ? sql`or id in (${values(ids)})` : sql``}
        ${readers ? sql`or lower(trim(email)) like '%@review.areun.ai'
          or encode(sha256(convert_to(id || ':' || lower(email), 'UTF8')), 'hex') = ${tossReviewHash()}` : sql``}
      union select admin_id from admin_actions where admin_id is not null
  `;
}

/**
 * 운영에서 지정한 주소와 계정만 사용한다. 관리자의 집·통신사 IP로 제외 범위를 자동 확장하지 않는다.
 *
 * report_sessions는 report_events도 참조해, 따로 적지 않으면 Postgres가 방문 전체를 먼저 만든 뒤 회원·작품·기간을 거른다.
 * not materialized로 바깥 조건이 색인까지 내려가게 한다. 본문에서 방문 전체를 여러 번 세는 조회만 repeated로 한 번 만들어 다시 쓴다.
 */
export function analyticsScope({ readers = false, repeated = false }: { readers?: boolean; repeated?: boolean } = {}) {
  const ips = officeIps();
  return sql`
    internal_users as (
      ${accountExclusions(readers, entries(process.env.ANALYTICS_INTERNAL_USER_IDS))}
      ${ips.length ? sql`union select user_id from "session" where ip_address in (${values(ips)})` : sql``}
    ),
    internal_visitors as (
      select distinct visitor_id from analytics_sessions
      where user_id in (select id from internal_users) and visitor_id is not null
    ),
    report_sessions as ${repeated ? sql`materialized` : sql`not materialized`} (
      select s.* from analytics_sessions s
      where not exists (select 1 from internal_users i where i.id = s.user_id)
        and not exists (select 1 from internal_visitors i where i.visitor_id = s.visitor_id)
        -- 해외 Linux Chrome 수집기 패턴. 로그인·클릭이나 첫 조작 외의 이벤트가 생기면 다시 집계한다.
        and not (
          s.device = 'desktop' and s.os = 'Linux' and s.browser = 'Chrome'
          and s.country not in ('', 'KR') and s.user_id is null
          and (s.landing_path = '/tags' or s.landing_path like '/tags/%'
            or (s.language = 'en-US' and s.timezone in ('America/New_York', 'America/Los_Angeles')
              and coalesce(s.screen_width, 0) = 1920 and coalesce(s.screen_height, 0) = 1080))
          -- 수집기도 화면을 굴려 첫 조작(reader_interaction)을 남긴다. s.events는 재전송된 묶음을 겹쳐 세므로 남은 기록의 종류로 가른다.
          and (s.events = 0 or (
            exists (select 1 from analytics_events e where e.session_id = s.id and e.name = 'reader_interaction')
            and not exists (select 1 from analytics_events e where e.session_id = s.id
              and e.type <> 'pageview' and e.name <> 'reader_interaction')
          ))
        )
    ),
    report_events as not materialized (
      select e.* from analytics_events e where exists (select 1 from report_sessions s where s.id = e.session_id)
    )`;
}

/**
 * 일반 이용자. analyticsScope({ readers: true })의 internal_users 다음에 붙인다.
 * 작품을 가졌거나 제작자로 선정된 계정은 자기 작품을 시험하는 대화가 많아 뺀다.
 */
export const readerAccounts = sql`
    makers as (
      select creator_id as id from characters
      union select id from "user" where founding_status <> ''
      union select granted_user_id from beta_creator_recipients where granted_user_id is not null
    ), readers as (
      select u.id, u.created_at from "user" u where u.role = 'user'
        and not exists(select 1 from internal_users i where i.id = u.id)
        and not exists(select 1 from makers m where m.id = u.id)
    )`;

/**
 * 보고에 쓰는 '가입' 회원. 한눈에 보기·광고비·가입·대시보드가 이 기준 하나만 쓴다.
 * 관리자·초기 시험·심사 계정과 클로즈베타 제작자를 빼고, 출시 뒤 제작을 시작한 회원은 남긴다.
 */
export const eligibleMember = sql`u.role = 'user' and lower(trim(u.email)) not like '%@drip.local'
  and u.founding_cohort is distinct from 1
  and not exists(select 1 from beta_creator_recipients b where b.granted_user_id = u.id)`;

export function reportMembers() {
  return sql`
    staff as (${accountExclusions(true)}),
    members as (
      select u.id, u.created_at from "user" u where ${eligibleMember} and not exists(select 1 from staff s where s.id = u.id)
    )`;
}

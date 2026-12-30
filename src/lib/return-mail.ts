import "server-only";
import { and, eq, isNull, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { returnReminders, user } from "@/db/schema";
import { companyRows } from "@/components/legal/company";
import { analyticsScope, readerAccounts } from "@/lib/analytics/audience";
import { mailEnabled, sendMail } from "@/lib/mail";
import { saveMarketingConsent } from "@/lib/marketing-consent";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay, shiftDay } from "@/lib/points";
import type { ReturnMailState } from "@/lib/return-visit";
import { attendanceRules, getSetting } from "@/lib/settings";

/*
 * 재방문 메일 실험. 마케팅 수신에 동의한 회원에게만, 하루 한 번 저녁 8시(KST)에 대화방으로 돌아올 링크를 보낸다.
 * - asked: 무료 답변을 다 쓴 화면에서 직접 신청한 회원. 모두 보낸다.
 * - test / control: 어제 가입해 대화한 뒤 오늘 돌아오지 않은 회원을 회원 ID로 절반씩 나눈다. control에는 보내지 않고 24시간 안에 돌아온 비율만 비교한다.
 * 보내기 전에 이미 돌아온 회원, 수신을 끈 회원, 탈퇴·정지 계정은 뺀다. 메일에는 작품 이름과 대화 내용을 넣지 않는다.
 */

const KEEP_DAYS = 90;
const SEND_LIMIT = 500;
/** 새벽까지 이어진 대화는 전날 이용으로 본다 (KST) */
const DAY_STARTS_AT = "06:00";

/** 개발 환경에서는 메일을 보내지 않고 기록만 하므로 화면을 확인할 수 있게 둔다 (lib/mail.ts). */
const canMail = () => mailEnabled() || process.env.NODE_ENV !== "production";
const siteUrl = () => process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
/** 신청하면 메일을 받을 날. 무료 답변이 다시 열리는 날과 같다. */
export const returnMailDay = (now = new Date()) => shiftDay(kstDay(now), 1);

type Reader = { id: string; emailVerified: boolean; suspendedUntil: Date | null };

export async function returnMailState(current: Reader, now = new Date()): Promise<ReturnMailState> {
  if (!canMail() || !current.emailVerified || isSuspended(current, now) || !(await getSetting("returnMailEnabled"))) return "off";
  const [row] = await db.select({ consent: user.marketingConsent, asked: returnReminders.id }).from(user)
    .leftJoin(returnReminders, and(eq(returnReminders.userId, user.id), eq(returnReminders.day, returnMailDay(now)), eq(returnReminders.kind, "asked")))
    .where(eq(user.id, current.id));
  if (!row) return "off";
  return !row.consent ? "consent" : row.asked ? "asked" : "ready";
}

/** 내일 메일을 신청한다. 아직 동의하지 않은 회원은 동의 문구를 보고 누른 경우(agree)에만 동의를 저장한다. */
export async function askReturnMail(current: Reader, agree: boolean, now = new Date()): Promise<ReturnMailState> {
  const state = await returnMailState(current, now);
  if (state === "off" || (state === "consent" && !agree)) return state;
  if (state === "consent") await saveMarketingConsent(current.id, { marketing: true, night: false }, now);
  await db.insert(returnReminders).values({ userId: current.id, day: returnMailDay(now), kind: "asked" })
    .onConflictDoUpdate({ target: [returnReminders.userId, returnReminders.day], set: { kind: "asked" }, setWhere: isNull(returnReminders.sentAt) });
  return "asked";
}

/** 신청만 취소한다. 수신 동의는 설정에서 따로 끈다. */
export async function cancelReturnMail(current: Reader, now = new Date()): Promise<ReturnMailState> {
  await db.delete(returnReminders).where(and(
    eq(returnReminders.userId, current.id), eq(returnReminders.day, returnMailDay(now)), eq(returnReminders.kind, "asked"), isNull(returnReminders.sentAt),
  ));
  return returnMailState(current, now);
}

/** 지금도 광고성 메일을 받을 수 있고 오늘 아직 대화하지 않은 회원. u는 "user" 표의 별칭이다. */
const reachable = (since: Date, now: Date) => sql`
  u.role = 'user' and u.marketing_consent and u.email_verified and u.deletion_requested_at is null
  and (u.suspended_until is null or u.suspended_until <= ${now.toISOString()}::timestamptz)
  and not exists(select 1 from ai_usage a where a.user_id = u.id and not a.admin_test and a.kind = 'chat' and a.ok and a.created_at >= ${since.toISOString()}::timestamptz)`;

async function rows<T>(query: SQL): Promise<T[]> {
  const result: unknown = await db.execute(query);
  return Array.isArray(result) ? result : (result as { rows: T[] }).rows;
}

/** 어제 가입해 대화까지 한 회원을 보내는 쪽과 비교군으로 나눈다. 같은 회원은 언제 실행해도 같은 쪽이다. */
async function assign(day: string, since: Date, now: Date) {
  await db.execute(sql`
    with ${analyticsScope({ readers: true })}, ${readerAccounts}
    insert into return_reminders (user_id, day, kind, created_at)
    select u.id, ${day}, case when get_byte(decode(md5('return:' || u.id), 'hex'), 0) % 2 = 0 then 'test' else 'control' end, ${now.toISOString()}::timestamptz
    from "user" u join readers r on r.id = u.id
    where u.created_at >= ${`${shiftDay(day, -1)}T00:00:00+09:00`}::timestamptz and u.created_at < ${`${day}T00:00:00+09:00`}::timestamptz
      and ${reachable(since, now)}
      and exists(select 1 from ai_usage a where a.user_id = u.id and not a.admin_test and a.kind = 'chat' and a.ok and a.room_id is not null)
    on conflict (user_id, day) do nothing`);
}

/** 저녁 cron(/api/cron/return). 실험을 껐거나 광고성 메일을 보낼 수 없는 시간이면 보내지 않고 null을 준다. */
export async function sendReturnMails(now = new Date()) {
  await db.delete(returnReminders).where(lt(returnReminders.day, shiftDay(kstDay(now), -KEEP_DAYS)));
  const hour = new Date(now.getTime() + 9 * 3_600_000).getUTCHours();
  if (!canMail() || hour < 8 || hour >= 21 || !(await getSetting("returnMailEnabled"))) return null;

  const day = kstDay(now);
  const since = new Date(`${day}T${DAY_STARTS_AT}:00+09:00`);
  await assign(day, since, now);
  const due = await rows<{ id: string }>(sql`
    select r.id from return_reminders r join "user" u on u.id = r.user_id
    where r.day = ${day} and r.kind in ('asked', 'test') and r.sent_at is null and ${reachable(since, now)}
    order by r.kind, r.id limit ${SEND_LIMIT}`);
  const { free } = await attendanceRules(day);
  const sender = companyRows().filter(row => ["name", "address", "phone", "email"].includes(row.field)).map(row => row.value).join(" · ");
  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    // 보내기 직전에 자격을 다시 확인하며 차지한다. 두 번 실행돼도 한 통만 나간다.
    const [target] = await rows<{ email: string }>(sql`
      update return_reminders r set sent_at = ${now.toISOString()}::timestamptz from "user" u
      where r.id = ${id} and r.sent_at is null and u.id = r.user_id and ${reachable(since, now)}
      returning u.email`);
    if (!target) continue;
    try {
      await sendMail({
        to: target.email,
        subject: free ? `(광고) 오늘의 무료 답변 ${free.limit}회가 열렸어요` : "(광고) 하던 대화가 기다리고 있어요",
        heading: free ? `무료 답변 ${free.limit}회, 오늘 자정까지` : "하던 대화, 이어서 할까요?",
        actionLabel: "이어서 대화하기",
        actionUrl: `${siteUrl()}/chats/last`,
        footer: sender,
        unsubscribeUrl: `${siteUrl()}/unsubscribe/${id}`,
      });
      sent++;
    } catch (err) {
      failed++;
      // 받았는지 알 수 없는 실패도 있어 다시 보내지 않고 비교에서도 뺀다.
      await db.update(returnReminders).set({ kind: "failed" }).where(eq(returnReminders.id, id));
      console.error("[return-mail]", err instanceof Error ? err.message : "error");
    }
  }
  return { due: due.length, sent, failed };
}

/** 메일의 수신 거부. 주소를 아는 사람은 이 회원의 광고성 정보 수신을 끌 수만 있다. */
export async function unsubscribeReturnMail(id: string, now = new Date()) {
  if (!z.uuid().safeParse(id).success) return false;
  const [row] = await db.select({ userId: returnReminders.userId }).from(returnReminders).where(eq(returnReminders.id, id));
  return Boolean(row && await saveMarketingConsent(row.userId, { marketing: false, night: false }, now));
}

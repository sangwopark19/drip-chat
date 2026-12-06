import "server-only";
import { and, count, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { FOUNDING_NAME } from "@/lib/config";
import { characters, characterUpdates, user } from "@/db/schema";
import { CLOSED_BETA_COHORT } from "@/lib/creator-rates";
import { notify } from "@/lib/notifications";
import { kstDay } from "@/lib/points";
import { claimMonthlyRun, getSettings, MONTHLY_RUN_DAYS } from "@/lib/settings";

/*
 * 파운딩 제작자(정책안 v2.8 3.6). 클로즈베타 1기(운영자 지정) + 출시 뒤 정한 날까지 캐릭터를 처음 전체 공개한 제작자 선착순(운영 설정).
 * - 혜택: 배분율 +3%p(lib/creator.ts FOUNDING_BONUS_RATE), 파운딩 배지. 최소 정산액은 다른 제작자와 같다(2026-11-06 면제 없앰).
 * - 유지: 매월 1일(KST, 실패하면 3일까지 다시) 최근 90일 안에 전체 공개 캐릭터를 수정 등록(character_updates)하거나 새로 공개했으면 유지한다.
 *   같은 날 여러 번 수정해도 한 번이지만, 판정은 '90일 안 1회 이상'이라 횟수는 세지 않는다.
 * - 3개월 연속 못 채우면 휴식 중(resting)으로 혜택을 멈추고, 다시 채운 다음 달 1일에 자동으로 되살린다(횟수 제한 없음).
 *   못 채운 첫째·둘째 달에는 알림을 보낸다.
 * - 클로즈베타 제작자(CLOSED_BETA_COHORT 기수)는 모집 때 '서비스 운영하는 동안 계속 적용'을 약속해 유지 판정을 하지 않는다.
 *   3만 크라운을 받을 때(lib/beta-creator-crowns.ts) 활동 중으로 지정되고, 박탈 말고는 바뀌지 않는다.
 *   혹시 휴식 중으로 남아 있어도 배분율 가산은 붙는다(lib/creator-rates.ts hasFoundingRateBonus).
 * - 영구 박탈(revoked)은 중대 위반 제재 때 운영자만 한다(lib/actions/admin-users.ts setFoundingStatus).
 */

export type FoundingStatus = "" | "active" | "resting" | "revoked";
export const FOUNDING_STATUSES: readonly FoundingStatus[] = ["", "active", "resting", "revoked"];
export const FOUNDING_LABEL: Record<FoundingStatus, string> = { "": "아님", active: "활동 중", resting: "휴식 중", revoked: "박탈" };
/** 유지 판정 기간(일) */
export const FOUNDING_ACTIVITY_DAYS = 90;
/** 연속으로 못 채우면 휴식 중이 되는 개월 수 */
export const FOUNDING_REST_AFTER = 3;

const DAY_MS = 86_400_000;

/** 최근 FOUNDING_ACTIVITY_DAYS일 안에 전체 공개 캐릭터를 새로 공개했거나 수정 등록한 제작자 (userIds 중) */
export async function activeCreatorIds(userIds: string[], now = new Date()) {
  if (!userIds.length) return new Set<string>();
  const since = new Date(now.getTime() - FOUNDING_ACTIVITY_DAYS * DAY_MS);
  const publicChar = and(inArray(characters.creatorId, userIds), eq(characters.status, "published"), eq(characters.visibility, "public"));
  const [published, updated] = await Promise.all([
    db.selectDistinct({ id: characters.creatorId }).from(characters).where(and(publicChar, gte(characters.publishedAt, since))),
    db
      .selectDistinct({ id: characters.creatorId })
      .from(characterUpdates)
      .innerJoin(characters, eq(characters.id, characterUpdates.characterId))
      .where(and(publicChar, gte(characterUpdates.createdAt, since))),
  ]);
  return new Set([...published, ...updated].map((r) => r.id));
}

/**
 * 매월 1일 유지 판정. 일일 cron이 부르고, 1일 실행이 실패하면 3일까지 다시 맡는다(MONTHLY_RUN_DAYS).
 * '이 달 판정함' 표시(foundingCheckedMonth)와 회원 상태 변경을 한 트랜잭션으로 묶어, 중간에 실패하면 모두 되돌아가 다시 판정한다
 * (개월 수를 두 번 세지 않는다). 알림은 커밋한 뒤 따로 보낸다. 판정한 제작자 수와 바뀐 상태 수를 돌려준다(판정할 때가 아니거나 이미 했으면 null).
 */
export async function checkFoundingMonthly(now = new Date()) {
  const today = kstDay(now);
  if (Number(today.slice(8)) > MONTHLY_RUN_DAYS) return null;
  const month = today.slice(0, 7);
  const { foundingCheckedMonth } = await getSettings(["foundingCheckedMonth"]);
  if (foundingCheckedMonth === month) return null;

  const members = await db
    .select({ id: user.id, status: user.foundingStatus, miss: user.foundingMissMonths })
    .from(user)
    .where(
      and(
        inArray(user.foundingStatus, ["active", "resting"]),
        or(isNull(user.foundingCohort), ne(user.foundingCohort, CLOSED_BETA_COHORT)),
      ),
    );
  const active = await activeCreatorIds(members.map((m) => m.id), now);
  const notices: { userId: string; notice: Parameters<typeof notify>[1] }[] = [];
  let changed = 0;
  const claimed = await db.transaction(async (tx) => {
    if (!(await claimMonthlyRun("foundingCheckedMonth", month, tx))) return false;
    for (const m of members) {
      if (active.has(m.id)) {
        await tx.update(user).set({ foundingStatus: "active", foundingMissMonths: 0 }).where(eq(user.id, m.id));
        if (m.status === "resting") {
          changed++;
          notices.push({
            userId: m.id,
            notice: {
              type: "reward",
              title: `${FOUNDING_NAME} 혜택이 다시 시작됐어요`,
              body: "최근 활동이 확인돼 배분율 가산이 이번 달부터 다시 적용돼요.",
              href: "/creator-club",
            },
          });
        }
        continue;
      }
      const miss = m.miss + 1;
      const rest = m.status === "active" && miss >= FOUNDING_REST_AFTER;
      await tx
        .update(user)
        .set({ foundingMissMonths: miss, ...(rest ? { foundingStatus: "resting" } : {}) })
        .where(eq(user.id, m.id));
      if (rest) {
        changed++;
        notices.push({
          userId: m.id,
          notice: {
            type: "system",
            title: `${FOUNDING_NAME}가 휴식 중으로 바뀌었어요`,
            body: `${FOUNDING_REST_AFTER}개월 연속 최근 ${FOUNDING_ACTIVITY_DAYS}일 안에 공개 캐릭터 업데이트·신작이 없었어요. 다시 업데이트하면 다음 달 1일에 자동으로 돌아와요.`,
            href: "/creator-club",
          },
        });
      } else if (m.status === "active") {
        notices.push({
          userId: m.id,
          notice: {
            type: "system",
            title: `${FOUNDING_NAME} 활동 조건을 ${miss}개월째 채우지 못했어요`,
            body: `최근 ${FOUNDING_ACTIVITY_DAYS}일 안에 공개 캐릭터를 업데이트하거나 신작을 공개해 주세요. ${FOUNDING_REST_AFTER}개월 연속이면 혜택이 잠시 멈춰요.`,
            href: "/creator-club",
          },
        });
      }
    }
    return true;
  });
  if (!claimed) return null;
  for (const n of notices) await notify(n.userId, n.notice).catch((err) => console.error("[founding:notify]", n.userId, err));
  return { checked: members.length, changed };
}

/**
 * 캐릭터를 처음 전체 공개한 제작자를 파운딩으로 받는다(출시 뒤 선착순). 운영 설정 foundingEnrollUntil(YYYY-MM-DD, 비우면 끔)까지,
 * 박탈 포함 파운딩 수가 foundingCap 아래일 때만. 이미 파운딩(또는 박탈)이면 아무것도 하지 않는다.
 */
export async function maybeEnrollFounding(userId: string, now = new Date()) {
  const { foundingEnrollUntil, foundingCap } = await getSettings(["foundingEnrollUntil", "foundingCap"]);
  if (!foundingEnrollUntil || kstDay(now) > foundingEnrollUntil) return false;
  const [{ value: members }] = await db.select({ value: count() }).from(user).where(sql`${user.foundingStatus} <> ''`);
  if (members >= foundingCap) return false;
  const [row] = await db
    .update(user)
    .set({ foundingStatus: "active", foundingSince: now, foundingMissMonths: 0 })
    .where(and(eq(user.id, userId), eq(user.foundingStatus, "")))
    .returning({ id: user.id });
  if (!row) return false;
  await notify(userId, {
    type: "reward",
    title: `${FOUNDING_NAME}가 되었어요`,
    body: `배분율 +3%p, ${FOUNDING_NAME} 배지를 서비스 운영 기간 동안 드려요. 제작자 클럽에서 유지 조건을 확인해 보세요.`,
    href: "/creator-club",
  });
  return true;
}

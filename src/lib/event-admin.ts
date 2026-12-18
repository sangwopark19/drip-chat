import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, characterTags, characterUpdates, pointLots, tags, user } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { choiceFromSource, type EventReward, type SiteEvent } from "@/lib/events";
import { candidateColumns, judgeEntries } from "@/lib/contest-entries";
import { ofReward } from "@/lib/event-rewards";

/*
 * 관리자 '이벤트' 화면(app/(main)/admin/events). 읽기만 한다.
 * 혜택 받은 사람(지급 묶음), 공모전 응모작(해시태그 단 캐릭터), 둘을 계정으로 대조한 결과를 낸다.
 * 회수와 정지는 이름을 눌러 사용자 화면에서 한다(lib/actions/admin-users.ts).
 */

export type EventClaim = {
  userId: string;
  name: string;
  email: string;
  choice: string;
  at: Date;
  /** 이 계정이 낸 응모작 수 (공모전이 없으면 0) */
  entries: number;
  /** 그 가운데 자동 조건을 통과한 응모작 수 */
  validEntries: number;
};

export type EventEntry = {
  id: string;
  name: string;
  imageUrl: string | null;
  creatorId: string;
  creatorName: string;
  creatorEmail: string;
  /** 부문 이름. 부문에 들지 않으면 null */
  division: string | null;
  issues: string[];
  publishedAt: Date | null;
  taggedAt: Date | null;
  enteredAt: Date | null;
  updatedAt: Date | null;
  chatCount: number;
  likeCount: number;
  scenarioCount: number;
  creditClaimed: boolean;
};

export type EventAdminData = {
  claims: EventClaim[];
  entries: EventEntry[];
  summary: {
    claimed: number;
    cap: number | null;
    byChoice: { label: string; count: number }[];
    entries: number;
    byDivision: { label: string; count: number }[];
    needsCheck: number;
    /** 자동 조건을 통과한 응모작을 하나 이상 낸 제작자 (참여 상품권 검토 후보) */
    qualifiedCreators: number;
    /** 크레딧을 받았지만 응모작이 없는 계정 */
    claimOnly: number;
    /** 응모했지만 크레딧을 받지 않은 제작자 */
    entryOnly: number;
  };
};

async function rewardClaims(reward: EventReward) {
  const rows = await db
    .select({ userId: pointLots.userId, name: user.name, email: user.email, source: pointLots.source, at: pointLots.createdAt })
    .from(pointLots)
    .innerJoin(user, eq(user.id, pointLots.userId))
    .where(ofReward(reward))
    .orderBy(desc(pointLots.createdAt));
  // 계정당 한 번이지만, 이전 지급 묶음이 겹쳐도 최신 기록만 센다
  const seen = new Set<string>();
  return rows.filter((r) => !seen.has(r.userId) && seen.add(r.userId));
}

async function taggedCharacters(tag: string) {
  return db
    .select({
      ...candidateColumns,
      name: characters.name,
      images: characters.images,
      coverImage: characters.coverImage,
      creatorName: user.name,
      creatorEmail: user.email,
      updatedAt: sql`(select max(${characterUpdates.createdAt}) from ${characterUpdates}
        where ${characterUpdates.characterId} = ${characters.id})`.mapWith(characterUpdates.createdAt),
      chatCount: characters.chatCount,
      likeCount: publicLikeCount,
    })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .innerJoin(characters, eq(characters.id, characterTags.characterId))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(eq(tags.name, tag), inArray(characters.status, ["published", "draft", "withdrawn"])))
    .orderBy(desc(characters.chatCount));
}

export async function eventAdminData(event: SiteEvent): Promise<EventAdminData> {
  const reward = event.reward;
  const contest = event.contest;
  const claimRows = reward ? await rewardClaims(reward) : [];
  const claimers = new Set(claimRows.map((r) => r.userId));

  const entries: EventEntry[] = contest
    ? judgeEntries(contest, await taggedCharacters(contest.tag)).map((c) => {
        return {
          id: c.id,
          name: c.name,
          imageUrl: c.coverImage || c.images[0]?.url || null,
          creatorId: c.creatorId,
          creatorName: c.creatorName,
          creatorEmail: c.creatorEmail,
          division: c.division?.label ?? null,
          issues: c.issues,
          taggedAt: c.taggedAt,
          enteredAt: c.enteredAt,
          publishedAt: c.publishedAt,
          updatedAt: c.updatedAt,
          chatCount: c.chatCount,
          likeCount: c.likeCount,
          scenarioCount: c.scenarioCount,
          creditClaimed: claimers.has(c.creatorId),
        };
      })
    : [];

  const byCreator = new Map<string, { all: number; valid: number }>();
  for (const e of entries) {
    const n = byCreator.get(e.creatorId) ?? { all: 0, valid: 0 };
    n.all += 1;
    if (e.issues.length === 0) n.valid += 1;
    byCreator.set(e.creatorId, n);
  }

  const claims: EventClaim[] = claimRows.map((r) => ({
    userId: r.userId,
    name: r.name,
    email: r.email,
    choice: (reward && choiceFromSource(reward, r.source)) || "",
    at: r.at,
    entries: byCreator.get(r.userId)?.all ?? 0,
    validEntries: byCreator.get(r.userId)?.valid ?? 0,
  }));

  return {
    claims,
    entries,
    summary: {
      claimed: claims.length,
      cap: reward?.cap ?? null,
      byChoice: (reward?.choices ?? []).map((c) => ({ label: c.label, count: claims.filter((x) => x.choice === c.label).length })),
      entries: entries.length,
      byDivision: (contest?.divisions ?? []).map((d) => ({ label: d.label, count: entries.filter((e) => e.division === d.label).length })),
      needsCheck: entries.filter((e) => e.issues.length > 0).length,
      qualifiedCreators: [...byCreator.values()].filter((n) => n.valid > 0).length,
      claimOnly: contest ? claims.filter((c) => c.entries === 0).length : 0,
      entryOnly: [...byCreator.keys()].filter((id) => !claimers.has(id)).length,
    },
  };
}

/** CSV 한 칸. 엑셀이 수식으로 읽지 않게 =, +, -, @로 시작하면 앞에 '를 붙인다 */
function cell(value: string | number | null) {
  const s = value === null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const kstText = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium" }).format(d) : "";

/** 엑셀에서 한글이 깨지지 않게 BOM을 붙인다 */
export function toCsv(header: string[], rows: (string | number | null)[][]) {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function claimsCsv(data: EventAdminData) {
  return toCsv(
    ["닉네임", "이메일", "고른 부문", "받은 때", "응모작", "자동 조건 통과작", "사용자 ID"],
    data.claims.map((c) => [c.name, c.email, c.choice, kstText(c.at), c.entries, c.validEntries, c.userId]),
  );
}

export function entriesCsv(data: EventAdminData, origin: string) {
  return toCsv(
    ["캐릭터", "부문", "확인할 점", "제작자", "제작자 이메일", "처음 공개", "태그 등록", "응모 등록", "마지막 수정 등록", "대화", "좋아요", "시작 상황", "크레딧 받음", "주소", "제작자 ID"],
    data.entries.map((e) => [
      e.name,
      e.division ?? "",
      e.issues.join(", "),
      e.creatorName,
      e.creatorEmail,
      kstText(e.publishedAt),
      kstText(e.taggedAt),
      kstText(e.enteredAt),
      kstText(e.updatedAt),
      e.chatCount,
      e.likeCount,
      e.scenarioCount,
      e.creditClaimed ? "예" : "아니요",
      `${origin}/character/${e.id}`,
      e.creatorId,
    ]),
  );
}

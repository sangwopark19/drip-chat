import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { characters, user } from "@/db/schema";
import { notBlockedWork } from "@/lib/access/blocks";
import { isSuspended } from "@/lib/moderation";
import { publicScenario } from "@/lib/opening-scene";
import { scenarioCard } from "@/lib/public-character";
import { mayAcceptInvite } from "@/lib/queries/invite-eligibility";
import { isPublicWork } from "@/lib/public-work";
import { listableWhere, type CharacterWithMeta } from "@/lib/queries/characters";
import type { ShareData, ShareScene } from "@/lib/scene-share";
import type { CurrentUser } from "@/lib/session";

/** 같은 장면의 유입을 집계하기 위한 공개 코드. 방문자별로 생성하지 않으며, 권한이나 보상을 증명하지 않는다. */
export function shareKey(work: string, scene = "") {
  return createHash("sha256").update(work + "/" + scene).digest("hex").slice(0, 10);
}

export function shareScenes(work: CharacterWithMeta): ShareScene[] {
  if (!isPublicWork(work)) return [];
  return work.scenarios.flatMap((s, i) => {
    if (!/^[\w-]{1,200}$/.test(s.id)) return [];
    const { title, preview } = scenarioCard(publicScenario(s, work.images), i, { user: "당신", char: work.name }, work.cast);
    return [{ id: s.id, title, preview, key: shareKey(work.id, s.id) }];
  });
}

export async function shareData(work: CharacterWithMeta, viewer: CurrentUser | null): Promise<ShareData | null> {
  const scenes = shareScenes(work);
  if (!scenes.length) return null;
  const result: ShareData = { scenes, official: false, source: null };
  if (!viewer || isSuspended(viewer)) return result;
  result.official = viewer.role === "admin";
  // 소개하는 제작자의 공개 대표작 하나로만 출처를 구별한다. 비공개작이나 계정 ID는 쓰지 않는다.
  const [origin] = viewer.id === work.creatorId ? [work] :
    await db.select({ id: characters.id, name: characters.name }).from(characters)
      .where(and(eq(characters.creatorId, viewer.id), listableWhere(null), notBlockedWork(viewer.id)))
      .orderBy(asc(characters.publishedAt), asc(characters.id)).limit(1);
  if (origin) result.source = { id: origin.id, name: origin.name, key: shareKey(origin.id) };
  return result;
}

export async function publicInviter(work: unknown, viewer: CurrentUser | null) {
  const id = z.uuid().safeParse(work);
  if (!id.success || (viewer && isSuspended(viewer))) return null;
  const [row] = await db.select({ name: user.name, code: user.referralCode, id: characters.id, creator: user.id })
    .from(characters).innerJoin(user, eq(characters.creatorId, user.id))
    .where(and(eq(characters.id, id.data), listableWhere(null),
      viewer ? and(ne(user.id, viewer.id), notBlockedWork(viewer.id)) : undefined));
  if (!row?.code || (viewer && !(await mayAcceptInvite(viewer.id, row.creator)))) return null;
  return { id: row.id, name: row.name, code: row.code };
}

/** 관리자 집계의 공개 코드를 현재 노출 가능한 작품명과 장면 순서에 대응한다. 원문과 회원 정보는 조회하지 않는다. */
export async function publicCampaignNames(labels: string[]) {
  const names = new Map<string, string>();
  const channels = { own: "제작자 소개", cross: "교차 추천", home: "공식 소개", card: "선택 카드", link: "독자 공유" };
  const campaigns = labels.flatMap(label => {
    const m = /^(?:maker_([a-f0-9]{10})|areun|reader) · (?:creator|owned|share) · scene_share · (own|cross|home|card|link)-([a-f0-9]{10})$/.exec(label);
    if (m) return [{ label, origin: m[1], channel: m[2], key: m[3] }];
    const ref = /^공유 코드 · w-([a-f0-9]{10})-(own|cross|home|card|link)$/.exec(label);
    return ref ? [{ label, origin: "", channel: ref[2], key: ref[1] }] : [];
  });
  if (!campaigns.length) return names;
  const works = await db.select({
    id: characters.id, name: characters.name,
    scenes: sql<string[]>`array(select s->>'id' from jsonb_array_elements(${characters.scenarios}) s)`,
  }).from(characters).where(listableWhere(null));
  const titles = new Map<string, string>();
  for (const w of works) {
    titles.set(shareKey(w.id), w.name);
    w.scenes.forEach((id, index) => titles.set(shareKey(w.id, id), `${w.name} · 시작 장면 ${index + 1}`));
  }
  for (const { label, origin, key, channel } of campaigns) {
    const target = titles.get(key);
    if (!target) continue;
    const from = channel === "cross" && titles.get(origin);
    names.set(label, `${channels[channel as keyof typeof channels]} · ${from ? from + " → " : ""}${target}`);
  }
  return names;
}

import "server-only";
import { and, eq } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { publicListingWhere } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { FORTUNE_CHARACTERS } from "./characters";
import { fortuneState, type FortuneKind } from "./shared";

/** 지금 운세를 쓸 수 있는지. 닫혀 있어도 관리자는 미리 본다. */
export async function fortuneAccess() {
  await connection(); // 설정 캐시와 오늘 날짜는 요청 시점에 읽는다
  const [me, enabled] = await Promise.all([getCurrentUser(), getSetting("fortuneEnabled")]);
  const state = fortuneState(enabled, kstDay());
  const preview = state !== "open" && me?.role === "admin";
  return { me, enabled, state, preview, usable: state === "open" || preview };
}

/** 운세 캐릭터를 공식 캐릭터로 공개해 두었으면 그 작품 주소. 아직 없으면 null */
export async function fortuneStory(kind: FortuneKind) {
  const [work] = await db.select({ id: characters.id }).from(characters)
    .where(and(publicListingWhere(), eq(characters.isOfficial, true), eq(characters.isAdult, false), eq(characters.name, FORTUNE_CHARACTERS[kind].name))).limit(1);
  return work ? `/character/${work.id}` : null;
}

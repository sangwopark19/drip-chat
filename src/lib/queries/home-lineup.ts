import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, characters, user } from "@/db/schema";
import { HOME_PAGE_SIZE } from "@/lib/discover";
import { coverImageUrl, listCharacters, publicListingWhere } from "@/lib/queries/characters";
import { canSeeAdult, type CurrentUser } from "@/lib/session";

export const homeArea = z.enum(["home", "christmas", "boost"]);
export type HomeArea = z.infer<typeof homeArea>;
export const LINEUP_KEYS = {
  home: "homeLineup",
  christmas: "homeLineup.christmas",
  boost: "homeLineup.boost",
} satisfies Record<HomeArea, string>;
const id = z.uuid("작품 번호를 확인해 주세요.").toLowerCase();
export const homeLineupSchema = z.strictObject({
  revision: z.uuid().nullable(),
  opening: z.array(id).max(HOME_PAGE_SIZE, `첫 화면은 최대 ${HOME_PAGE_SIZE}편까지 지정할 수 있어요.`),
  later: z.array(id),
}).refine(
  ({ opening, later }) => new Set([...opening, ...later]).size === opening.length + later.length,
  "같은 작품을 두 번 지정할 수 없어요.",
);

export type HomeLineup = z.infer<typeof homeLineupSchema>;
export type HomeLineups = Record<HomeArea, HomeLineup>;

// 홈 편성 순서. 이름 변경·동명 작품의 영향을 받지 않도록 공개 작품 ID를 쓴다.
const opening = [
  "dab8d2e7-ce74-42bb-a83f-8f20672f5f6f",
  "3e2bd607-8457-4c0e-8f38-956fdfa2232b",
  "43024a5a-3936-47ce-8d21-99d677415b0e",
  "e73bf360-d7ee-4b09-b416-47e1a4e02d36",
  "097662c3-52f5-4b18-87b6-2cbb5458371d",
  "d0e8a40d-bcbd-41ac-9a02-9582346e4bbb",
  "7c4186e4-6c4d-489b-8d13-d20db9eea38a",
  "100c8de0-4767-420a-aba3-0c8bbc2ed728",
  "f9ed8f33-c4b4-45d5-9b8b-c5269006cded",
  "fbe0dbad-eb69-467f-a9a0-59edba3702f2",
  "e91f75f7-38fa-4d40-9386-2c909db05f1c",
];
const later = ["5573b4f7-7a07-479b-968e-b9e07cdf8fa1"];

/** 첫 저장 전에는 기존 편성을 유지한다. 직접 비운 목록은 그대로 둔다. */
export async function readHomeLineups(): Promise<HomeLineups> {
  await connection();
  const rows = await db.select({ key: appSettings.key, value: appSettings.value }).from(appSettings)
    .where(inArray(appSettings.key, Object.values(LINEUP_KEYS)));
  const result: HomeLineups = {
    home: { revision: null, opening, later },
    christmas: { revision: null, opening: [], later: [] },
    boost: { revision: null, opening: [], later: [] },
  };
  for (const area of homeArea.options) {
    const row = rows.find(row => row.key === LINEUP_KEYS[area]);
    if (!row) continue;
    const parsed = homeLineupSchema.safeParse(row.value);
    if (parsed.success && parsed.data.revision) result[area] = parsed.data;
  }
  return result;
}

/** 관리자 전용. 개인별 추천 조건과 무관하게 편성하되 성인 표지는 열람 가능한 경우에만 보낸다. */
export async function lineupCatalog(admin: CurrentUser) {
  await connection();
  const rows = await db.select({
    id: characters.id, name: characters.name, creatorName: user.name, tagline: characters.tagline,
    imageUrl: coverImageUrl, isAdult: characters.isAdult,
    creatorId: characters.creatorId, publishedAt: characters.publishedAt, chatCount: characters.chatCount,
  }).from(characters).innerJoin(user, eq(user.id, characters.creatorId))
    .where(publicListingWhere()).orderBy(desc(characters.publishedAt), characters.id);
  return canSeeAdult(admin) ? rows : rows.map(item => item.isAdult ? { ...item, imageUrl: null } : item);
}

export type LineupItem = Pick<Awaited<ReturnType<typeof lineupCatalog>>[number],
  "id" | "name" | "creatorName" | "tagline" | "imageUrl" | "isAdult">;

/** 기존 목록의 15편 제한과 무관하게 조회한다. 공개·심사·차단·성인·선호 조건은 홈과 같다. */
export async function homeLineup(viewer: CurrentUser | null, pairing: string, config: HomeLineup) {
  const ids = [...config.opening, ...config.later];
  if (!ids.length) return [];
  const items = await listCharacters({ viewer, preferPairing: pairing, ids, limit: ids.length });
  const byId = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => byId.get(id) ?? []);
}

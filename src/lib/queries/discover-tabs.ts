import "server-only";
import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { createMemo, oneAtATime } from "@/lib/dev-notes/memo";
import { TODAY_NEW_HOURS, type TabCounts } from "@/lib/discover";
import { NEW_CHARACTER_DAYS, pairingWhere, publicListingWhere, rankCharacters, romanceWhere } from "@/lib/queries/characters";
import { canSeeAdult, type CurrentUser } from "@/lib/session";

const HOUR_MS = 3_600_000;

/** 탐색 탭마다 공개작이 몇 편인지. general은 전체 이용가만, all은 성인작까지 센다 */
export async function countTabWorks(now = Date.now()): Promise<{ general: TabCounts; all: TabCounts }> {
  await connection();
  const since = (hours: number) => gte(characters.publishedAt, new Date(now - hours * HOUR_MS));
  const tabs: Record<string, SQL> = {
    "/bl": pairingWhere("bl")!,
    "/hl": pairingWhere("hl")!,
    "/gl": pairingWhere("gl")!,
    "/romance": romanceWhere(),
    "/new": since(NEW_CHARACTER_DAYS * 24),
    "/today": since(TODAY_NEW_HOURS),
    "/drip-only": eq(characters.isExclusive, true),
    "/official": eq(characters.isOfficial, true),
  };
  const general = eq(characters.isAdult, false);
  const count = (where: SQL) => sql<number>`(count(*) filter (where ${where}))::int`;
  const columns = Object.fromEntries(Object.entries(tabs).flatMap(([href, where]) =>
    [["general:" + href, count(and(general, where)!)], ["all:" + href, count(where)]]));
  const [row] = await db.select(columns).from(characters).where(publicListingWhere());
  const pick = (scope: string) => Object.fromEntries(Object.keys(tabs).map(href => [href, row[`${scope}:${href}`]]));
  return { general: pick("general"), all: pick("all") };
}

/** 탭은 모든 탐색 화면(크롤러 포함)이 그리므로 인스턴스에서 1분 기억한다. 조회가 실패하면 모든 탭을 보인다 */
const counts = createMemo<Awaited<ReturnType<typeof countTabWorks>> | null>(oneAtATime(() => countTabWorks()), {
  ttlMs: 60_000, failTtlMs: 10_000, fallback: null, label: "discover tab counts",
});

/** 이 방문자가 볼 수 있는 공개작 수. 차단한 작품까지는 빼지 않는다 */
export async function tabCounts(viewer: CurrentUser | null): Promise<TabCounts | null> {
  const value = await counts.get();
  return value && value[canSeeAdult(viewer) ? "all" : "general"];
}

/** 지금 인기 줄에 두는 작품 수 */
const POPULAR_SIZE = 12;

const guestPopular = createMemo(oneAtATime(() => rankCharacters({ viewer: null, hours: 24 * 7, limit: POPULAR_SIZE })), {
  ttlMs: 60_000, failTtlMs: 10_000, fallback: [], label: "popular works",
});

/** 최근 7일 대화순 작품. 빈 화면과 검색 첫 화면이 함께 쓴다. 비회원 값은 모두 같으므로 인스턴스에서 1분 기억한다 */
export function popularWorks(viewer: CurrentUser | null) {
  return viewer ? rankCharacters({ viewer, hours: 24 * 7, limit: POPULAR_SIZE }) : guestPopular.get();
}

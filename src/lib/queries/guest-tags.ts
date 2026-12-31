import "server-only";
import { createMemo, oneAtATime } from "@/lib/dev-notes/memo";
import { tagKey } from "@/lib/discover";
import { explorerTags, listCharacters, type CharacterCardData, type CharacterSort } from "@/lib/queries/characters";

/*
 * 비회원 태그 화면(/tags)의 데이터. 자동 수집기가 태그 조합 주소를 하루 200만 번 넘게 열어(2026-12)
 * 요청마다 DB를 읽으면 배포 승격처럼 인스턴스가 한꺼번에 새로 뜰 때 풀러 연결 한도(200)를 넘는다.
 * 조합은 끝이 없어 주소별로 기억해도 소용이 없으므로, 공개 작품을 한 번 읽어 두고 메모리에서 거른다.
 * 비회원에게는 차단·성인 보기 같은 개인 조건이 없어 모두 같은 값을 쓴다. 회원은 지금처럼 요청마다 읽는다.
 */

/** 새 작품·숨김 조치가 비회원 태그 화면에 늦게 보일 수 있는 시간 */
const TTL_MS = 30_000;
const FAIL_TTL_MS = 10_000;
/** 조회가 실패하는 동안 마지막으로 읽은 값을 대신 쓰는 최대 시간 */
const STALE_MS = 5 * 60_000;
/** 공개 작품이 이보다 많아지면 메모리에 다 올리지 않고 조합마다 DB에서 읽는다 */
export const GUEST_CATALOG_LIMIT = 1000;

type GuestTags = Awaited<ReturnType<typeof explorerTags>> & { works: CharacterCardData[] | null };

let last: { at: number; value: GuestTags } | null = null;

const memo = createMemo<GuestTags | null>(
  oneAtATime(async () => {
    // 연결을 하나만 쓰도록 차례로 읽는다.
    const tags = await explorerTags(null);
    const works = await listCharacters({ viewer: null, sort: "popular", limit: GUEST_CATALOG_LIMIT + 1 });
    const value = { ...tags, works: works.length > GUEST_CATALOG_LIMIT ? null : works };
    last = { at: Date.now(), value };
    return value;
  }),
  { ttlMs: TTL_MS, failTtlMs: FAIL_TTL_MS, fallback: null, label: "guest tags", clock: () => Date.now() },
);

export async function guestTags(): Promise<GuestTags> {
  const value = await memo.get();
  if (value) return value;
  if (last && Date.now() - last.at < STALE_MS) return last.value;
  throw new Error("guest_tags_unavailable");
}

/** listCharacters({ viewer: null, tagsAll, sort, limit })와 같은 결과. works는 대화순으로 읽은 전체 공개 작품이다. */
export function pickByTags(works: CharacterCardData[], tagsAll: string[], sort: CharacterSort, limit: number) {
  const keys = tagsAll.map(tagKey);
  const items = works.filter((c) => keys.every((key) => c.tags.some((t) => tagKey(t) === key)));
  if (sort === "likes") items.sort((a, b) => b.likeCount - a.likeCount || b.chatCount - a.chatCount);
  // Postgres의 desc처럼 공개 시각이 없는 작품이 앞에 온다.
  else if (sort === "new") items.sort((a, b) => (b.publishedAt?.getTime() ?? Infinity) - (a.publishedAt?.getTime() ?? Infinity) || 0);
  return items.slice(0, limit);
}

export async function guestTagWorks(tagsAll: string[], sort: CharacterSort, limit: number) {
  const { works } = await guestTags();
  return works ? pickByTags(works, tagsAll, sort, limit) : listCharacters({ viewer: null, tagsAll, sort, limit });
}

/** 테스트용: 기억한 값을 비운다 */
export function clearGuestTags() {
  memo.clear();
  last = null;
}

import Link from "next/link";
import { HScroll } from "@/components/common/h-scroll";
import { CoverRow } from "@/components/home/home-sections";
import { listCharacters } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

/** 선호와 충돌하지 않는 단독작 및 관계 장르를 정하지 않은 로맨스만 안내한다. */
export async function RomancePicks({ viewer, pairing }: { viewer: CurrentUser | null; pairing: string }) {
  const [romance, exclusive] = await Promise.all([
    listCharacters({ viewer, unpairedOnly: true, romanceOnly: true, sort: "new", limit: 8 }),
    listCharacters({ viewer, exclusiveOnly: true, preferPairing: pairing, sort: "new", limit: 8 }),
  ]);
  if (!romance.length && !exclusive.length) return null;
  const items = romance.length ? romance : exclusive;
  const tags = [...new Set(items.flatMap((item) => item.tags.filter((tag) => !/^(bl|hl|gl|\.{1,2})$/i.test(tag)).slice(0, 2)))].slice(0, 7);
  return (
    <div key="romance-picks" className="flex min-w-0 flex-col gap-3">
      <CoverRow title={romance.length ? "관계 미지정 로맨스" : "아른에서만 만나는 작품"} items={items}
        description={romance.length ? "BL·HL·GL을 따로 정하지 않은 로맨스와 로판이에요." : undefined}
        href={romance.length ? "/romance?pairing=none" : "/drip-only"} />
      {(tags.length > 0 || (romance.length > 0 && exclusive.length > 0)) && (
        <HScroll label="다른 작품 탐색" className="gap-2">
          {romance.length > 0 && exclusive.length > 0 && (
            <Link href="/drip-only" className="flex min-h-10 shrink-0 items-center rounded-full bg-primary/10 px-4 text-sm font-semibold text-primary">아른 온리</Link>
          )}
          {tags.map(tag => (
            <Link key={tag} href={`/tags/${encodeURIComponent(tag)}`} prefetch={false}
              className="flex min-h-10 shrink-0 items-center rounded-full border border-border px-4 text-sm hover:text-primary">#{tag}</Link>
          ))}
        </HScroll>
      )}
    </div>
  );
}

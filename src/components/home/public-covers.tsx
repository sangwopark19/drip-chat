import { IntentLink as Link } from "@/components/layout/intent-link";
import { PosterImage } from "@/components/character/poster-image";
import type { PublicCover } from "@/lib/queries/public-covers";

/** 일반 작품 순위나 광고에 섞지 않는 공개용 서지 정보. */
export function PublicCovers({ items }: { items: PublicCover[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="성인 작품 공개 표지" className="col-span-full row-start-2 min-w-0 border-y py-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">성인 작품
          <span className="grid size-6 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black">19</span>
        </h2>
        <span className="text-xs text-muted-foreground">대화 전 성인 인증이 필요해요</span>
      </div>
      <div className="grid auto-cols-[43%] grid-flow-col gap-2.5 overflow-x-auto pb-2 sm:auto-cols-[29%] sm:gap-4 lg:auto-cols-[calc((100%_-_64px)_/_5)]">
        {items.map(item => (
          <Link key={item.id} href={`/character/${item.id}`} className="group min-w-0 rounded-xl">
            <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted">
              <PosterImage src={item.imageUrl} priority={false} />
              <span aria-label="청소년 이용불가" className="absolute top-2 right-2 grid size-6 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black">19</span>
            </div>
            <h3 className="mt-2 line-clamp-2 font-bold break-words group-hover:text-primary">{item.name}</h3>
            <p className="mt-1 line-clamp-2 text-[13px] break-words text-foreground/75">{item.intro}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

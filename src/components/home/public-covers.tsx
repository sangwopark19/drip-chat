import { CardFrame } from "@/components/character/character-card";
import { HScroll } from "@/components/common/h-scroll";
import { SectionHead } from "@/components/home/home-sections";
import { IntentLink as Link } from "@/components/layout/intent-link";
import type { PublicCover } from "@/lib/queries/public-covers";

const MARK = "grid size-6 shrink-0 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black";

/** 심사한 성인 작품 표지 줄. 일반 작품 순위나 광고에 섞지 않는 공개용 서지 정보만 보인다. */
export function PublicCovers({ items }: { items: PublicCover[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="성인 작품 공개 표지" className="min-w-0">
      <HScroll posters label="성인 작품" heading={
        <SectionHead title="성인 작품" description="대화 전 성인 인증이 필요해요" href="/adult" mark={<span className={MARK}>19</span>} />
      }>
        {items.map(item => (
          <Link key={item.id} href={`/character/${item.id}`} className="group flex min-w-0 flex-col rounded-poster">
            <CardFrame imageUrl={item.imageUrl} name={item.name} line={item.intro}
              mark={<span aria-label="청소년 이용불가" className={`absolute top-2 right-2 ${MARK}`}>19</span>} />
          </Link>
        ))}
      </HScroll>
    </section>
  );
}

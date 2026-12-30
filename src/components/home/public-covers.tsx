import { CardFrame } from "@/components/character/character-card";
import { HScroll } from "@/components/common/h-scroll";
import { SectionHead } from "@/components/home/home-sections";
import { IntentLink as Link } from "@/components/layout/intent-link";
import { Button } from "@/components/ui/button";
import type { PublicCover } from "@/lib/queries/public-covers";

const MARK = "grid size-6 shrink-0 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black";

/** 심사한 표지가 없을 때 인증 화면으로 가는 한 줄. 작품의 이름과 표지는 보이지 않는다. */
export function AdultEntry() {
  return (
    <section aria-label="성인 작품" className="flex min-w-0 items-center justify-between gap-3 rounded-card border bg-card py-2.5 pr-2.5 pl-4">
      <h2 className="flex min-w-0 items-center gap-2 text-title font-bold">성인 작품<span className={MARK}>19</span></h2>
      <Button asChild variant="outline" size="lg"><Link href="/adult">인증하고 보기</Link></Button>
    </section>
  );
}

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

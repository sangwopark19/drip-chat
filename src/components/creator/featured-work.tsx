import { CoverCard, SectionHead } from "@/components/home/home-sections";
import { CoverGridSkeleton } from "@/components/discover/tab-board";
import type { CharacterCardData } from "@/lib/queries/characters";

export function FeaturedWork({ c, others }: { c: CharacterCardData; others: CharacterCardData[] }) {
  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="공개 작품" />
      <div className="poster-grid">
        <div className="flex min-w-0 flex-col gap-1">
          <CoverCard c={c} priority showCreator={false} />
          <span className="text-sm font-semibold text-primary">대표작</span>
        </div>
        {others.map(item => <CoverCard key={item.id} c={item} showCreator={false} />)}
      </div>
    </section>
  );
}

export function FeaturedWorkSkeleton() {
  return <CoverGridSkeleton count={6} />;
}

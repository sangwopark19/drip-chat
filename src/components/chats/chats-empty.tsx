import Link from "next/link";
import { CoverCard } from "@/components/home/home-sections";
import type { CharacterCardData } from "@/lib/queries/characters";

/** 첫 대화 추천도 홈·탐색과 동일한 표지와 등급 표시를 쓴다. */
export function ChatsEmpty({ picks }: { picks: CharacterCardData[] }) {
  return (
    <>
      <h1 className="font-serif text-2xl font-bold lg:text-[30px]">채팅</h1>
      <p className="text-muted-foreground">아직 시작한 대화가 없어요.</p>
      {picks.length > 0 && (
        <section className="mt-3">
          <h2 className="mb-4 font-serif text-xl font-semibold">첫 대화 추천</h2>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4">
            {picks.map((c) => (
              <li key={c.id} className="min-w-0">
                <CoverCard c={c} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <Link href="/" className="mx-auto mt-2 inline-flex min-h-11 items-center rounded-lg px-4 font-semibold text-primary hover:bg-muted">
        작품 둘러보기
      </Link>
    </>
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import NextLink from "next/link";
import { CharacterCard, type CardWork } from "@/components/character/character-card";
import { Button } from "@/components/ui/button";
import { HOME_PAGE_SIZE } from "@/lib/discover";

/** 홈의 '모든 작품' 격자. 더보기 범위를 주소에 남겨 상세에서 돌아올 때도 보던 데까지 유지한다. */
export function HomeCatalog({ works, firstCount }: { works: CardWork[]; firstCount: number }) {
  const query = useSearchParams();
  const page = Number(query.get("more"));
  const pages = Number.isSafeInteger(page) && page > 0 ? Math.min(page, works.length) : 0;
  const limit = Math.min(works.length, firstCount + pages * HOME_PAGE_SIZE);
  const params = new URLSearchParams(query);
  params.set("more", String(pages + 1));
  const href = "/?" + params;
  return (
    <>
      <p className="sr-only" aria-live="polite">작품 {limit}편 표시</p>
      <div className="poster-grid">
        {works.slice(0, limit).map(work => <CharacterCard key={work.id} c={work} />)}
      </div>
      {limit < works.length && (
        <Button asChild variant="outline" size="lg" className="mt-6 self-center">
          {/* JS가 준비되기 전에도 같은 목록을 열 수 있게 실제 주소를 둔다. 준비된 뒤에는 내려받은 목록 안에서만 늘려 서버 요청을 막는다. */}
          <NextLink href={href} prefetch={false} rel="nofollow"
            onNavigate={event => {
              event.preventDefault();
              window.history.replaceState(null, "", href + window.location.hash);
            }}>
            작품 더보기
          </NextLink>
        </Button>
      )}
    </>
  );
}

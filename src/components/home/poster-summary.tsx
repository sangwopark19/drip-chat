import type { ReactNode } from "react";
import { pairingBadges } from "@/lib/pairing";

/**
 * 앱 웹뷰의 작품 카드 하나: 표지(3:4)와 그 아래 이름·관계·이야기 두 줄. 홈·태그·랭킹·검색·관련 작품이 모두 이 모양을 쓴다.
 * 웹의 character/character-card.tsx CardFrame과 같은 모양이다(그 파일은 next/link 때문에 앱 화면에 싣지 못한다).
 * 표지는 해당 세션에서 승인된 파일을, 순위처럼 표지 위에 얹는 표시와 함께 children으로 넣는다.
 */
export function PosterSummary({ children, title, pairing = "", line }: {
  children: ReactNode;
  title: string;
  pairing?: string;
  line?: string;
}) {
  const [label, ...others] = pairingBadges(pairing);
  return (
    <>
      <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-poster bg-muted">{children}</span>
      <span className="flex min-w-0 flex-col gap-0.5 pt-2">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 flex-1 truncate text-name font-bold">{title}</span>
          {label && !others.length && <span className="shrink-0 text-label font-bold text-subtle">{label}</span>}
        </span>
        {line && <span className="line-clamp-2 font-serif text-line [overflow-wrap:anywhere] text-muted-foreground">{line}</span>}
      </span>
    </>
  );
}

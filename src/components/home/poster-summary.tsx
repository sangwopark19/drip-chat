import type { ReactNode } from "react";

/** 앱 웹뷰 목록의 표지와 문구. 표지는 해당 세션에서 승인된 파일을 넣는다. 웹의 작품 카드는 character/character-card.tsx다. */
export function PosterSummary({
  children,
  title,
  blurb,
}: {
  children: ReactNode;
  title: string;
  blurb?: string | null;
}) {
  return (
    <>
      <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-muted">{children}</span>
      <span className="mt-2.5 line-clamp-2 text-base font-bold leading-snug tracking-tight [overflow-wrap:anywhere] group-hover:text-primary lg:text-lg">
        {title}
      </span>
      {blurb && (
        <span className="mt-0.5 line-clamp-2 min-h-[3em] text-[13px] leading-[1.5] font-medium break-words text-foreground/75 lg:text-sm">
          {blurb}
        </span>
      )}
    </>
  );
}

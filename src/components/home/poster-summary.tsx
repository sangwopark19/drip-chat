import type { ReactNode } from "react";

/** 홈 카드의 표지와 문구. 웹은 공개 이미지, 앱은 해당 세션에서 승인된 파일을 넣는다. */
export function PosterSummary({
  children,
  title,
  rank,
  blurb,
  web,
}: {
  web?: boolean;
  children: ReactNode;
  title: string;
  rank?: number;
  blurb?: string | null;
}) {
  const Title = web ? "h2" : "span";
  const Intro = web ? "p" : "span";
  return (
    <>
      <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-muted">{children}</span>
      <Title className="mt-2.5 line-clamp-2 text-base font-bold leading-snug tracking-tight [overflow-wrap:anywhere] group-hover:text-primary lg:text-lg">
        {rank && (
          <span className="mr-1.5 text-primary">
            {rank}
            <span className="sr-only">위</span>
          </span>
        )}
        {title}
      </Title>
      {blurb && (
        <Intro className="mt-0.5 line-clamp-2 min-h-[3em] text-[13px] leading-[1.5] font-medium break-words text-foreground/75 lg:text-sm">
          {blurb}
        </Intro>
      )}
    </>
  );
}

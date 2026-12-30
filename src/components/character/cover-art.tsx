"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { PosterImage, usePosterPreview } from "./poster-image";

/** 받을 필요가 없는 폭에서 그림 대신 쓰는 1px 그림 */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

/**
 * 화면을 채우는 표지. PosterImage가 쓰는 목록용 미리보기는 폭 384px이라 큰 자리에서 흐리다.
 * 미리보기를 바탕에 깔아 바로 보이게 하고 원본을 그 위에 올린다. 원본을 못 받으면 미리보기가 남는다.
 */
export function CoverArt({ src, alt = "", priority, mobileOnly, className }: {
  src: string | null;
  alt?: string;
  priority?: boolean;
  /** 1024px부터 가려지는 자리면 그 폭에서는 원본을 받지 않는다 */
  mobileOnly?: boolean;
  className?: string;
}) {
  const preview = usePosterPreview(src ?? "");
  const [failed, setFailed] = useState<string>();
  if (!src) return <PosterImage src={null} />;
  // eslint-disable-next-line @next/next/no-img-element
  const image = <img src={src} alt={alt} draggable={false} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async"
    onError={() => setFailed(src)} className={cn("size-full object-cover object-top", className)} />;
  return (
    <span className="absolute inset-0 block bg-muted bg-cover bg-top" style={{ backgroundImage: `url(${JSON.stringify(preview)})` }}>
      {failed === src ? <span className="sr-only">{alt}</span>
        : mobileOnly ? <picture><source media="(min-width: 64rem)" srcSet={BLANK} />{image}</picture> : image}
    </span>
  );
}

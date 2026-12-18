"use client";

import { useState } from "react";
import { AreunMark } from "@/components/brand/logo";

/** 공개용으로 선별된 URL만 사용한다. 실패 시 다른 에셋 주소를 추측하지 않는다. */
export function PosterImage({ src, priority }: { src: string | null; priority?: boolean }) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) {
    return (
      <span className="absolute inset-0 grid place-items-center text-muted-foreground">
        <AreunMark className="w-1/3 max-w-16" />
        <span className="sr-only">표지 없음</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      ref={image => {
        // 브라우저가 수화 전에 실패한 이미지에는 오류 이벤트가 다시 오지 않는다.
        if (image?.complete && image.naturalWidth === 0) setFailed(src);
      }}
      alt="" width={360} height={480} loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"} decoding="async" onError={() => setFailed(src)}
      className="size-full object-cover transition-[filter] group-hover:brightness-95" />
  );
}

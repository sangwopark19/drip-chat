"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { AreunMark } from "@/components/brand/logo";
import { posterPreview } from "@/lib/poster-url";

const UploadPrefix = createContext<string | null>(null);

export function PosterStorage({ prefix, children }: { prefix: string | null; children: ReactNode }) {
  return <UploadPrefix value={prefix}>{children}</UploadPrefix>;
}

/** 같은 표지의 작은 미리보기 주소. 큰 그림을 받는 동안 바탕에 깐다. */
export function usePosterPreview(src: string) {
  return posterPreview(src, useContext(UploadPrefix));
}

/** 공개용으로 선별된 URL만 사용한다. 실패 시 다른 에셋 주소를 추측하지 않는다. */
export function PosterImage({ src, priority }: { src: string | null; priority?: boolean }) {
  const prefix = useContext(UploadPrefix);
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) {
    return (
      <span className="absolute inset-0 grid place-items-center text-muted-foreground">
        <AreunMark className="w-1/3 max-w-16" />
        <span className="sr-only">표지 없음</span>
      </span>
    );
  }
  const preview = posterPreview(src, prefix);
  // 변환 실패 시 같은 공개 원본으로 한 번만 돌아간다.
  const url = failed === preview ? src : preview;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={url} src={url}
      ref={image => {
        // 브라우저가 수화 전에 실패한 이미지에는 오류 이벤트가 다시 오지 않는다.
        if (image?.complete && image.naturalWidth === 0) setFailed(url);
      }}
      alt="" width={360} height={480} loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"} decoding="async" onError={() => setFailed(url)}
      className="size-full object-cover object-top transition-[filter] group-hover:brightness-95" />
  );
}

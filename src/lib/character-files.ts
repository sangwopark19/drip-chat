/** 현재 그림과 함께 편집 원본도 소유권·등급·용량·정리 대상이다. 예전 임시 저장은 모양을 모른다. */
export function cropSources(crops: unknown): string[] {
  if (!crops || typeof crops !== "object") return [];
  const { main, cover, assets } = crops as Record<string, { source?: unknown }>;
  const extras: unknown[] = Array.isArray(assets) ? assets.map(item => item?.source) : [];
  return [main?.source, cover?.source, ...extras].filter((s): s is string => typeof s === "string" && !!s);
}

export function characterFileUrls(c: { images: readonly { url: string }[]; coverImage?: string | null; imageCrops?: unknown }): string[] {
  return [...c.images.map(i => i.url), ...(c.coverImage ? [c.coverImage] : []), ...cropSources(c.imageCrops)];
}

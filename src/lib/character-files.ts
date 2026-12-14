/** 캐릭터(또는 제작 화면 초안)가 쓰는 파일 주소: 이미지(대표·에셋)와 목록 표지(썸네일) */
export function characterFileUrls(c: { images: readonly { url: string }[]; coverImage?: string | null }): string[] {
  return [...c.images.map((i) => i.url), ...(c.coverImage ? [c.coverImage] : [])];
}

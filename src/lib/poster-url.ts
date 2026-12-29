/** /api/upload가 발급하는 공개 파일만 허용한다. 크기·저장소·외부 주소는 요청에서 받지 않는다. */
export function isPosterPath(path: string) {
  return /^[a-zA-Z0-9_-]{12,64}\/[a-zA-Z0-9_-]{16}\.(?:jpg|png|webp|gif)$/.test(path);
}

export function posterPreview(src: string, prefix: string | null) {
  if (!prefix || !src.startsWith(prefix)) return src;
  const path = src.slice(prefix.length);
  return isPosterPath(path) ? "/api/posters/" + path : src;
}

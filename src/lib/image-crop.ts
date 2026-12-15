export type Frame = { x: number; y: number; zoom: number; turn: number };
type Crop = Frame & { source: string; url: string };
export type ImageCrops = { main?: Crop; cover?: Crop; assets?: Crop[] };

/** 기기 업로드만 다시 인코딩한다. AI 이미지의 생성 표시·원본 등급은 그대로 유지한다. */
export const canCropUpload = (url: string) => /\/u\/[^/?#]+\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(url);
export const CENTER: Frame = { x: 0.5, y: 0.5, zoom: 1, turn: 0 };

export function currentCrops(draft: { images: { url: string }[]; coverImage: string; imageCrops?: ImageCrops }) {
  const previous = draft.imageCrops;
  if (!previous) return;
  // 에셋으로 옮겨도 결과 주소로 구도를 찾는다. 작품에서 실제로 뺀 그림만 정리한다.
  const byUrl = new Map((previous.assets ?? []).map(c => [c.url, c]));
  if (previous.main) byUrl.set(previous.main.url, previous.main);
  const main = byUrl.get(draft.images[0]?.url);
  const cover = previous.cover?.url === draft.coverImage ? previous.cover : undefined;
  const assets = draft.images.slice(1).flatMap(i => byUrl.get(i.url) ?? []);
  if (main || cover || assets.length) return { ...(main && { main }), ...(cover && { cover }), ...(assets.length && { assets }) };
}

// 회전한 이미지에서 3:4로 보이는 사각형을 구한다. x·y는 이동 가능한 거리의 비율이다.
export function cropRect(width: number, height: number, frame: Frame) {
  const [w, h] = frame.turn % 2 ? [height, width] : [width, height];
  const unit = Math.min(w / 3, h / 4) / frame.zoom;
  const dx = Math.max(0, w - 3 * unit);
  const dy = Math.max(0, h - 4 * unit);
  return { dx, dy, left: dx * frame.x, top: dy * frame.y, w, h, unit };
}

export function pan(frame: Frame, rect: ReturnType<typeof cropRect>, x: number, y: number) {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return {
    ...frame,
    x: rect.dx ? clamp(frame.x - (x * 3 * rect.unit) / rect.dx) : 0.5,
    y: rect.dy ? clamp(frame.y - (y * 4 * rect.unit) / rect.dy) : 0.5,
  };
}

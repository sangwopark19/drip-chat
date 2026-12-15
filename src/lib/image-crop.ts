export type Frame = { x: number; y: number; zoom: number; turn: number };
export type ImageCrops = Partial<Record<"main" | "cover", Frame & { source: string; url: string }>>;
export const CENTER: Frame = { x: 0.5, y: 0.5, zoom: 1, turn: 0 };

export function currentCrops(draft: { images: { url: string }[]; coverImage: string; imageCrops?: ImageCrops }) {
  const { main, cover } = draft.imageCrops ?? {};
  if ((!main || main.url === draft.images[0]?.url) && (!cover || cover.url === draft.coverImage)) return draft.imageCrops;
  if (main && main.url === draft.images[0]?.url) return { main };
  if (cover && cover.url === draft.coverImage) return { cover };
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

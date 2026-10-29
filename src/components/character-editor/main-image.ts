import { newDraftId, type DraftImage } from "@/lib/validation/character";

/** 대표 이미지는 항상 공개라 비공개 표시를 지운다. */
function asPublic(image: DraftImage): DraftImage {
  const next = { ...image };
  delete next.hidden;
  return next;
}

/**
 * index번 에셋을 대표 이미지(0번)로 올리고 원래 대표 이미지는 그 자리로 보낸다.
 * 감정 라벨·코드는 각 이미지에 그대로 붙어 간다.
 */
export function promoteToMain(images: DraftImage[], index: number): DraftImage[] {
  if (index < 1 || index >= images.length) return images;
  const next = [...images];
  next[0] = asPublic(images[index]);
  next[index] = asPublic(images[0]);
  return next;
}

/**
 * 대표 이미지를 이 주소로 바꾼다. 이미 에셋에 있는 이미지면 그 에셋을 대표로 올리고,
 * 새 이미지면 대표 이미지의 주소만 바꾼다(라벨·코드 유지). 대표가 없으면 새로 만든다.
 */
export function withMainImage(images: DraftImage[], url: string): DraftImage[] {
  const index = images.findIndex((i) => i.url === url);
  if (index === 0) return images;
  if (index > 0) return promoteToMain(images, index);
  if (!images.length) return [{ id: newDraftId(), url, emotion: "기본" }];
  return [{ ...images[0], url }, ...images.slice(1)];
}

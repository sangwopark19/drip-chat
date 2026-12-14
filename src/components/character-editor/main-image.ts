import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { newDraftId, newImageCode, withImageCodes, type DraftImage } from "@/lib/validation/character";

/*
 * 대표 이미지(0번)와 캐릭터 에셋 목록을 다루는 순수 함수. 대표 이미지는 항상 0번에 고정하고 공개로 둔다.
 */

/** 대표 이미지를 새로 만들 때 붙이는 감정 라벨 */
export const MAIN_IMAGE_EMOTION = "기본";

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
 * 새 이미지면 대표 이미지의 주소만 바꾼다(라벨·코드 유지). 대표가 없으면 이미지 코드를 붙여 새로 만든다.
 */
export function withMainImage(images: DraftImage[], url: string): DraftImage[] {
  const index = images.findIndex((i) => i.url === url);
  if (index === 0) return images;
  if (index > 0) return promoteToMain(images, index);
  if (!images.length) return [{ id: newDraftId(), url, emotion: MAIN_IMAGE_EMOTION, code: newImageCode() }];
  return [{ ...images[0], url }, ...images.slice(1)];
}

/** index번 이미지의 그림만 바꾼다(교체). 라벨·공개 여부·코드는 그대로 두고, 대표 이미지는 공개로 둔다. */
export function replaceImageUrl(images: DraftImage[], index: number, url: string): DraftImage[] {
  if (index < 0 || index >= images.length) return images;
  return images.map((image, i) => (i === index ? (i === 0 ? asPublic({ ...image, url }) : { ...image, url }) : image));
}

/** 에셋 순서 바꾸기: from번을 to번 자리로 옮긴다. 대표 이미지(0번)는 움직이지 않는다. */
export function moveImage(images: DraftImage[], from: number, to: number): DraftImage[] {
  if (from < 1 || to < 1 || from >= images.length || to >= images.length || from === to) return images;
  const next = [...images];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * 새 에셋을 뒤에 붙인다. 이미 있는 주소는 건너뛰고, 한도(CHARACTER_IMAGES_MAX)를 넘는 것은 버리며, 코드가 없으면 자동으로 붙인다.
 * 넣은 개수를 함께 돌려준다.
 */
export function appendImages(images: DraftImage[], added: (Omit<DraftImage, "id"> & { id?: string })[]): { images: DraftImage[]; added: number } {
  const urls = new Set(images.map((i) => i.url));
  const room = CHARACTER_IMAGES_MAX - images.length;
  const fresh = added
    .filter((a) => {
      if (urls.has(a.url)) return false;
      urls.add(a.url);
      return true;
    })
    .slice(0, Math.max(room, 0))
    .map((a) => ({ ...a, id: a.id ?? newDraftId() }));
  if (!fresh.length) return { images, added: 0 };
  return { images: withImageCodes([...images, ...fresh]), added: fresh.length };
}

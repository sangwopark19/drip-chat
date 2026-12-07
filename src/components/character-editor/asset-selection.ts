import type { DraftImage } from "@/lib/validation/character";

/*
 * 캐릭터 에셋 일괄 선택의 순수 함수. 선택은 이미지 ID로 한다(순서를 바꿔도 같은 이미지가 선택된 채로 남는다).
 * 대표 이미지(0번)는 늘 공개이고 지울 수 없어서, 일괄 비공개·삭제는 대표 이미지를 건너뛰고 알려 준다.
 */

/** 지금 목록에 있는 ID만 남긴다 (삭제·교체 뒤 사라진 선택 정리) */
export function pruneSelection(selected: ReadonlySet<string>, images: readonly DraftImage[]): Set<string> {
  const ids = new Set(images.map((i) => i.id));
  return new Set([...selected].filter((id) => ids.has(id)));
}

export function toggleSelection(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** 전체 선택 상태: 모두·일부·없음 */
export function selectionState(selected: ReadonlySet<string>, images: readonly DraftImage[]): "all" | "some" | "none" {
  const count = images.filter((i) => selected.has(i.id)).length;
  if (!count) return "none";
  return count === images.length ? "all" : "some";
}

/** 전체 선택/해제: 모두 선택돼 있으면 비우고, 아니면 모두 고른다 */
export function toggleAll(selected: ReadonlySet<string>, images: readonly DraftImage[]): Set<string> {
  return selectionState(selected, images) === "all" ? new Set() : new Set(images.map((i) => i.id));
}

/** 고른 에셋을 공개/비공개로. 대표 이미지는 비공개로 바꾸지 않는다 */
export function setSelectedHidden(images: readonly DraftImage[], selected: ReadonlySet<string>, hidden: boolean) {
  let changed = 0;
  let skippedCover = false;
  const next = images.map((image, index) => {
    if (!selected.has(image.id)) return image;
    if (index === 0) {
      if (hidden) skippedCover = true;
      return image;
    }
    if (Boolean(image.hidden) === hidden) return image;
    changed++;
    if (hidden) return { ...image, hidden: true };
    const open = { ...image };
    delete open.hidden;
    return open;
  });
  return { images: next, changed, skippedCover };
}

/** 고른 에셋을 지운다. 대표 이미지는 남긴다 */
export function removeSelected(images: readonly DraftImage[], selected: ReadonlySet<string>) {
  const skippedCover = images.length > 0 && selected.has(images[0].id);
  const removed = images.filter((image, index) => index > 0 && selected.has(image.id));
  const next = images.filter((image, index) => index === 0 || !selected.has(image.id));
  return { images: next, removed, skippedCover };
}

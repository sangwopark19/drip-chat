import "server-only";
import type { CharacterImage } from "@/db/schema";
import { bodyImageOptions, shownAssetIds } from "@/lib/chat-markdown";
import { publicImagePrefixes } from "@/lib/storage";

/** 시작 상황 첫 대사에 비공개 에셋 이미지 코드가 있으면 새 방에서 처음부터 해금할 에셋 (답변 본문 코드와 같은 규칙) */
export function openingUnlocks(firstMessage: string | undefined, images: CharacterImage[]) {
  if (!firstMessage) return [];
  const shown = new Set(shownAssetIds(firstMessage, bodyImageOptions(images, publicImagePrefixes(), { imagesEnabled: true, multiImage: true })));
  return images.filter(i => i.hidden && shown.has(i.id)).map(i => i.id);
}

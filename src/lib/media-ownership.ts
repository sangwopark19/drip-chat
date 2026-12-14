import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { imageGenerations } from "@/db/schema";
import { isSeedImagePath } from "@/lib/seed-images";
import { isOwnUploadUrl } from "@/lib/storage";

/**
 * 캐릭터·게시글에 넣으려는 이미지 주소를 검증한다.
 * - 이미 그 콘텐츠에 있던 이미지(existing)는 성인에서 전체 이용가로 바꿀 때만 다시 확인한다. 시드 캐릭터의 정적 이미지(/seed/)도 이렇게만 남는다.
 * - 내가 업로드한 파일(/u/<내 ID>/)은 허용한다.
 * - AI로 만든 이미지는 내가 만든 것만, 성인 이미지는 성인 콘텐츠에만 허용한다.
 * - 다른 콘텐츠의 시드 이미지와 그 밖의 외부 주소는 거부한다. 문제가 있으면 사용자에게 보여 줄 메시지를 돌려준다.
 */
export async function checkImageUrls(
  userId: string,
  urls: string[],
  opts: { adult: boolean; wasAdult?: boolean; existing?: Iterable<string> },
): Promise<string | null> {
  const existing = new Set(opts.existing ?? []);
  const recheck = opts.wasAdult && !opts.adult;
  const pending = [...new Set(urls)].filter((url) => {
    if (isOwnUploadUrl(url, userId)) return false;
    if (!existing.has(url)) return true;
    return recheck && !isSeedImagePath(url);
  });
  if (!pending.length) return null;
  if (pending.some(isSeedImagePath)) return "기본 제공 이미지는 원래 있던 캐릭터에서만 쓸 수 있어요";
  const generated = await db
    .select({ url: imageGenerations.url, userId: imageGenerations.userId, isAdult: imageGenerations.isAdult })
    .from(imageGenerations)
    .where(inArray(imageGenerations.url, pending));
  const byUrl = new Map(generated.map((g) => [g.url, g]));
  for (const url of pending) {
    const g = byUrl.get(url);
    if (!g) return "직접 업로드했거나 AI로 만든 이미지만 쓸 수 있어요";
    if (g.userId !== userId) return "다른 사람이 만든 이미지는 쓸 수 없어요";
    if (g.isAdult && !opts.adult) return "성인 이미지는 성인 콘텐츠에만 넣을 수 있어요";
  }
  return null;
}

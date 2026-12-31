import "server-only";
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { appSettings, workVersions, type CharacterImage } from "@/db/schema";
import { mobileCoverUrl } from "@/lib/validation/mobile-studio";
import { storageKeyOf } from "@/lib/storage";
import type { Executor } from "@/lib/points";

// 웹 게시물 승인과 파일 승인을 분리한다. 판을 바꾸면 기존 파일 승인도 재사용하지 않는다.
const checksum = z.string().regex(/^[a-f0-9]{64}$/);
const schema = z.array(z.object({ id: z.uuid(), urlHash: checksum, sha256: checksum }));
export type ReviewedArt = z.infer<typeof schema>;
export const artKey = (version: string) => "mobileArt:v1:" + version;
export const artJoin = eq(appSettings.key, sql`'mobileArt:v1:' || ${workVersions.id}::text`);
export const hashArt = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 제작자 본인이 올리거나 만든 저장소 파일만 앱 그림 후보로 쓴다. */
export function ownArtKey(url: string, creator: string) {
  const key = storageKeyOf(url);
  return key && (key.startsWith("u/" + creator + "/") || key.startsWith("gen/" + creator + "/")) ? key : null;
}

export function approvedFile(url: string, creator: string, value: unknown) {
  const key = ownArtKey(url, creator);
  if (!key) return;
  const entry = schema.safeParse(value).data?.find((file) => file.urlHash === hashArt(url));
  return entry && { ...entry, key };
}

export async function attachArt(db: Executor, version: string, creator: string, images: CharacterImage[]) {
  if (!images.length) return images;
  const [review] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, artKey(version)));
  if (!review) return images;
  return images.map((image) => {
    const file = !image.hidden && approvedFile(image.url, creator, review.value);
    return file ? { ...image, url: mobileCoverUrl(file.id) } : image;
  });
}

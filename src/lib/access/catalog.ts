import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { appSettings, characters, user, workVersions } from "@/db/schema";
import { cardBlurb, publicText } from "@/lib/character-intro";
import { publicGallery } from "@/lib/public-character";
import { mobileCoverId } from "@/lib/validation/mobile-studio";
import { approvedOpening } from "@/lib/mobile/reader-scene";
import { appText } from "@/lib/mobile/reader-text";
import type { Executor } from "@/lib/points";
import { eligibleWork, displayWork } from "./works";
import { approvedFile, artJoin } from "./reviewed-art";

// 공개 응답은 승인 판에서 허용한 필드만 구성한다. 원본 주소, 프롬프트, 인기 수치는 반환하지 않는다.
export async function catalog(db: Executor, viewer?: string, workId?: string) {
  const rows = await db
    .select({
      workId: workVersions.workId,
      versionId: workVersions.id,
      version: workVersions.number,
      source: workVersions.source,
      files: appSettings.value,
      creator: user.name,
      popularity: characters.chatCount,
    })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .leftJoin(appSettings, artJoin)
    .where(and(eligibleWork(viewer, !workId), workId ? eq(characters.id, workId) : undefined))
    .orderBy(desc(characters.publishedAt), asc(characters.id));
  const items = rows.flatMap(({ workId, versionId, version, source, files, creator, popularity }) => {
    const { name: title, description, creatorId } = source;
    const scenes = source.scenarios.map((scene) => {
      const opening = approvedOpening(scene, title, "당신", source.cast ?? []);
      return {
        key: scene.id,
        label: publicText(scene.title, title),
        preview: (opening?.situation || opening?.firstMessage || "").slice(0, 320),
      };
    });
    if (!displayWork({ title, description, scenes })) return [];
    const { galleryImages } = publicGallery(source);
    const gallery = [
      ...new Set(
        galleryImages.flatMap((img) => {
          const id = mobileCoverId(img.url) ?? approvedFile(img.url, creatorId, files)?.id;
          return id ? [id] : [];
        }),
      ),
    ];
    const blurb = cardBlurb(source);
    return [
      {
        popularity,
        card: {
          workId,
          versionId,
          version,
          title,
          description: publicText(description, title),
          blurb: appText(blurb) ? blurb : "",
          creator: creator && appText(creator) ? creator : "",
          tags: (source.tags ?? []).filter((tag) => tag.length <= 32 && appText(tag)),
          pairing: ["hl", "bl", "gl", "all"].includes(source.pairing ?? "") ? source.pairing : undefined,
          scenes,
          gallery,
          coverId: gallery[0] ?? null,
        },
      },
    ];
  });
  const ranks = new Map(
    [...items].sort((a, b) => b.popularity - a.popularity).map((item, i) => [item.card.workId, i + 1]),
  );
  return items.map(({ card }) => ({ ...card, rank: ranks.get(card.workId) }));
}

import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { roomClassifications } from "@/db/mobile-access";
import { appSettings, characters, chatRooms, user, workVersions } from "@/db/schema";
import { cardBlurb, publicText } from "@/lib/character-intro";
import { openingLine } from "@/lib/home-quote";
import { chatPlainText } from "@/lib/chat-preview";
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
      official: characters.isOfficial,
      exclusive: characters.isExclusive,
      publishedAt: characters.publishedAt,
    })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .leftJoin(appSettings, artJoin)
    .where(and(eligibleWork(viewer, !workId), workId ? eq(characters.id, workId) : undefined))
    .orderBy(desc(characters.publishedAt), asc(characters.id));
  const items = rows.flatMap(({ workId, versionId, version, source, files, creator, popularity, official, exclusive, publishedAt }) => {
    const { name: title, description, creatorId } = source;
    const spoken = (text = "") => chatPlainText(text, { cast: source.cast, characterName: title })
      .replace(/^@[^@\n]{1,40}@\s*/gm, "").slice(0, 1500);
    const openings: string[] = [];
    const scenes = source.scenarios.map((scene) => {
      const opening = approvedOpening(scene, title, "당신", source.cast ?? []);
      openings.push(opening?.firstMessage ?? "");
      return {
        key: scene.id,
        label: publicText(scene.title, title),
        preview: (opening?.situation || opening?.firstMessage || "").slice(0, 320),
        // 상세의 '첫 장면' 카드. 웹처럼 첫 상황과 첫 대사를 나눠 보인다.
        situation: spoken(opening?.situation),
        firstMessage: spoken(opening?.firstMessage),
        speaker: opening?.speaker,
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
    const quote = openingLine({ name: title, description: publicText(description, title), firstMessage: openings[0] });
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
          quote: quote && appText(quote) ? quote : undefined,
          official,
          exclusive,
          publishedAt: publishedAt?.toISOString(),
          creator: creator && appText(creator) ? creator : "",
          tags: (source.tags ?? []).filter((tag) => tag.length <= 32 && appText(tag)),
          pairing: ["hl", "bl", "gl", "both"].includes(source.pairing ?? "") ? source.pairing : undefined,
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

/** 이 회원이 대화 중인 장면에 최근 순서(1부터)를 붙인다. '이어서 대화하기'가 여는 방(start.ts의 resume)과 같은 조건이다. */
export async function withTalking<T extends { workId: string; scenes: { key: string }[] }>(db: Executor, viewer: string, items: T[], workId?: string) {
  const rooms = await db
    .select({ workId: chatRooms.characterId, key: roomClassifications.scenarioKey })
    .from(chatRooms)
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .where(and(eq(chatRooms.userId, viewer), currentRoomMode(viewer), eq(roomClassifications.adultSeen, false), workId ? eq(chatRooms.characterId, workId) : undefined))
    .orderBy(desc(chatRooms.lastMessageAt), desc(chatRooms.id));
  const order = new Map<string, number>();
  for (const room of rooms) {
    const at = room.workId + ":" + room.key;
    if (!order.has(at)) order.set(at, order.size + 1);
  }
  return items.map((item) => ({
    ...item,
    scenes: item.scenes.map((scene) => {
      const talking = order.get(item.workId + ":" + scene.key);
      return talking ? { ...scene, talking } : scene;
    }),
  }));
}

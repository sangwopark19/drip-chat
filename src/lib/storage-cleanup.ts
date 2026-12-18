import "server-only";
import { cropSources } from "@/lib/character-files";
import { and, asc, eq, inArray, isNotNull, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { audioFiles } from "@/lib/chat/audio-files";
import { db } from "@/db";
import { versionAssets, workVersions } from "@/db/mobile-access";
import { banners, characterDrafts, characters, chatRooms, imageGenerations, messages, posts, siteEvents, siteEventRevisions, storageDeletions, user } from "@/db/schema";
import type { Executor } from "@/lib/points";
import { storage, storageKeyOf } from "@/lib/storage";

/*
 * 저장소 파일 정리. 행을 지우거나 이미지를 바꾸는 쪽은 놓은 파일을 대기열(storage_deletions)에 쌓기만 하고,
 * 매일 정기 작업(purgeStorageDeletions)이 저장소에서 지운다. 저장소 요청을 트랜잭션 밖으로 빼고, 실패하면 다음 날 다시 지우려고
 * 이렇게 한다(자동 충전 카드의 purgeRemovedBillingCards와 같은 방식).
 * - 파일 하나: 같은 파일을 여러 행이 함께 쓸 수 있다(캐릭터 복제, 임시 저장 내역, AI 이미지 앨범과 캐릭터 에셋, 분기한 대화방의 장면 이미지·음성).
 *   지울 때 usedKeys가 보는 곳 중 하나라도 그 주소를 쓰면 대기열에서만 빼고 파일은 둔다. 그 행이 주소를 놓을 때 다시 쌓인다.
 * - 폴더(/로 끝남): 탈퇴 계정의 업로드·AI 이미지 폴더, 지운 대화방의 음성 폴더. 폴더 안 파일을 모두 읽어 같은 기준으로 지운다.
 * 시드 이미지(/seed/)·외부 주소는 저장소 파일이 아니라 쌓지 않는다(storageKeyOf). 알림 썸네일(notifications.image_url)과
 * 대화 본문에 적힌 주소는 쓰는 곳으로 보지 않는다(알림은 정기 작업이 지우고, 본문은 다 읽어 볼 수 없다).
 */

/** 정기 작업 한 번에 처리하는 대기열 행 수 */
const PURGE_ROWS = 200;
/** 쓰는 곳을 한 번에 확인하는 파일 수 */
const CHECK_BATCH = 100;

const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** 계정이 올린 파일 폴더: 업로드(프로필·캐릭터·게시글 이미지)와 AI 이미지 */
export const userStorageFolders = (userId: string) => [`u/${userId}/`, `gen/${userId}/`];

/** 대화방의 음성 듣기 파일 폴더 */
export const roomStorageFolder = (roomId: string) => `tts/${roomId}/`;

/** before에는 있고 after에는 없는 주소 (이미지를 바꾸거나 뺀 경우) */
export function droppedUrls(before: Iterable<string>, after: Iterable<string>) {
  const kept = new Set(after);
  return [...new Set(before)].filter((url) => !kept.has(url));
}

/** 임시 저장 내역(character_drafts.data)의 이미지 주소. 형식이 다르면 빈 목록 */
export function draftImageUrls(images: unknown): string[] {
  if (!Array.isArray(images)) return [];
  return images.flatMap((i) => (i && typeof i === "object" && typeof (i as { url?: unknown }).url === "string" ? [(i as { url: string }).url] : []));
}

/** 임시 저장 내역의 이미지와 목록 표지 주소 (character_drafts.data의 images·coverImage를 따로 읽은 행) */
export function draftFileUrls(row: { images: unknown; cover?: unknown; imageCrops?: unknown }): string[] {
  return [...draftImageUrls(row.images), ...(typeof row.cover === "string" && row.cover ? [row.cover] : []), ...cropSources(row.imageCrops)];
}

/** 행이 놓은 파일 주소를 지울 대기열에 쌓는다. 저장소 파일이 아닌 주소는 건너뛴다 */
export async function queueStorageDeletion(tx: Executor, urls: Iterable<string | null | undefined>) {
  const keys = new Set<string>();
  for (const url of urls) {
    const key = url ? storageKeyOf(url) : null;
    if (key) keys.add(key);
  }
  await queueKeys(tx, [...keys]);
}

/** 폴더 안 파일을 모두 지울 대기열에 쌓는다 (탈퇴 계정·지운 대화방) */
export async function queueStorageFolders(tx: Executor, folders: string[]) {
  await queueKeys(tx, folders.map((f) => (f.endsWith("/") ? f : `${f}/`)));
}

/**
 * 지우려는 내 대화방의 장면 이미지·음성과 음성 폴더를 쌓는다. 방을 지우기 전에 부른다(지우지 못해도 방이 쓰는 파일은 정기 작업이 남긴다).
 * 분기한 방은 원래 방의 장면 이미지·음성 주소를 그대로 복사하므로, 다른 방 폴더에 있는 파일도 주소로 쌓는다.
 */
export async function queueRoomFiles(tx: Executor, userId: string, roomIds: string[]) {
  if (!roomIds.length) return;
  const rooms = await tx
    .select({ id: chatRooms.id })
    .from(chatRooms)
    .where(and(eq(chatRooms.userId, userId), inArray(chatRooms.id, roomIds)));
  if (!rooms.length) return;
  const ids = rooms.map((r) => r.id);
  const media = await tx
    .select({ attachments: messages.attachments, audio: messages.audio })
    .from(messages)
    .where(and(inArray(messages.roomId, ids), or(sql`${messages.attachments} <> '[]'::jsonb`, isNotNull(messages.audio))));
  await queueStorageDeletion(tx, media.flatMap((m) => [...m.attachments.map((a) => a.url), ...audioFiles(m.audio).map(file => file.url)]));
  await queueStorageFolders(tx, ids.map(roomStorageFolder));
}

async function queueKeys(tx: Executor, keys: string[]) {
  if (!keys.length) return;
  await tx
    .insert(storageDeletions)
    .values(keys.map((key) => ({ key })))
    .onConflictDoNothing();
}

/** 메시지 음성 주소 (부분 인덱스 messages_audio_url_idx와 같은 식) */
const MESSAGE_AUDIO_URL = sql<string>`${messages.audio}->>'url'`;

/** jsonb 배열 열이 items 중 하나라도 담고 있는지 */
const containsAny = (column: SQLWrapper, items: unknown[]): SQL | undefined =>
  or(...items.map((item) => sql`${column} @> ${JSON.stringify([item])}::jsonb`));

/**
 * 아직 쓰는 곳이 있는 파일 키: 프로필 이미지, 캐릭터 이미지·목록 표지(삭제한 캐릭터 포함), 게시글 이미지, AI 이미지 앨범, 임시 저장 내역(표지 포함), 배너,
 * 그 사용자 대화방의 장면 이미지(gen/<사용자>/), 메시지 음성(tts/<방>/).
 */
export async function usedKeys(keys: string[]): Promise<Set<string>> {
  const driver = storage();
  const keyByUrl = new Map(keys.map((k) => [driver.url(k), k]));
  const urls = [...keyByUrl.keys()];
  const used = new Set<string>();
  if (!urls.length) return used;
  const mark = (url: string | null | undefined) => {
    const key = url ? keyByUrl.get(url) : undefined;
    if (key) used.add(key);
  };
  const imageItems = urls.map((url) => ({ url }));
  const draftImages = sql<unknown>`${characterDrafts.data}->'images'`;
  const draftCover = sql<string>`${characterDrafts.data}->>'coverImage'`;

  const draftCrops = sql`${characterDrafts.data}->'imageCrops'`;
  const cropMatch = (field: SQLWrapper) => or(
    ...["main", "cover"].map(key => inArray(sql<string>`${field}->${key}::text->>'source'`, urls)),
    containsAny(sql`${field}->'assets'`, urls.map(source => ({ source }))),
  );
  const eventImage = sql<string>`${siteEvents.data} #>> '{image,src}'`;
  const revisionImage = sql<string>`${siteEventRevisions.data} #>> '{image,src}'`;
  const [profiles, characterRows, coverRows, postRows, generated, drafts, draftCovers, eventRows, revisionRows, bannerRows, crops, savedCrops, versionRows] = await Promise.all([
    db.select({ url: user.image }).from(user).where(inArray(user.image, urls)),
    db.select({ images: characters.images }).from(characters).where(containsAny(characters.images, imageItems)),
    db.select({ url: characters.coverImage }).from(characters).where(inArray(characters.coverImage, urls)),
    db.select({ images: posts.images }).from(posts).where(containsAny(posts.images, urls)),
    db.select({ url: imageGenerations.url }).from(imageGenerations).where(inArray(imageGenerations.url, urls)),
    db
      .select({ images: draftImages })
      .from(characterDrafts)
      .where(and(sql`jsonb_typeof(${draftImages}) = 'array'`, containsAny(draftImages, imageItems))),
    db.select({ url: draftCover }).from(characterDrafts).where(inArray(draftCover, urls)),
    db.select({ url: eventImage }).from(siteEvents).where(inArray(eventImage, urls)),
    db.select({ url: revisionImage }).from(siteEventRevisions).where(inArray(revisionImage, urls)),
    db.select({ url: banners.imageUrl }).from(banners).where(inArray(banners.imageUrl, urls)),
    db.select({ data: characters.imageCrops }).from(characters).where(cropMatch(characters.imageCrops)),
    db.select({ data: draftCrops }).from(characterDrafts).where(cropMatch(draftCrops)),
    db.select({ url: versionAssets.url }).from(versionAssets)
      .innerJoin(workVersions, eq(workVersions.id, versionAssets.versionId))
      .where(and(inArray(versionAssets.url, urls), or(eq(workVersions.active, true), eq(workVersions.state, "pending")))),
  ]);
  for (const r of [...crops, ...savedCrops]) for (const source of cropSources(r.data)) mark(source);
  for (const r of profiles) mark(r.url);
  for (const r of characterRows) for (const i of r.images) mark(i.url);
  for (const r of coverRows) mark(r.url);
  for (const r of draftCovers) mark(r.url);
  for (const r of postRows) for (const url of r.images) mark(url);
  for (const r of generated) mark(r.url);
  for (const r of drafts) for (const url of draftImageUrls(r.images)) mark(url);
  for (const r of bannerRows) mark(r.url);
  for (const r of eventRows) mark(r.url);
  for (const r of revisionRows) mark(r.url);
  for (const r of versionRows) mark(r.url);

  // 장면 이미지는 그린 사용자의 대화방 메시지(분기한 방 포함)에만 붙는다.
  const genKeys = keys.filter((k) => k.startsWith("gen/"));
  const owners = [...new Set(genKeys.map((k) => k.split("/")[1]))];
  if (owners.length) {
    const attached = await db
      .select({ attachments: messages.attachments })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(
        and(
          inArray(chatRooms.userId, owners),
          sql`${messages.attachments} <> '[]'::jsonb`,
          containsAny(messages.attachments, genKeys.map((k) => ({ url: driver.url(k) }))),
        ),
      );
    for (const r of attached) for (const a of r.attachments) mark(a.url);
  }

  // 음성 파일은 tts/<방>/<메시지>-<해시>.mp3로 저장하고, 같은 내용을 다시 들을 때 메시지 audio의 주소를 다시 쓴다.
  // 분기한 방은 원래 방의 음성 주소를 그대로 복사하므로 키의 방만 보지 않고 모든 메시지를 본다(messages_audio_url_idx).
  const ttsUrls = keys.filter((k) => k.startsWith("tts/")).map((k) => driver.url(k));
  if (ttsUrls.length) {
    const voiced = await db
      .select({ audio: messages.audio })
      .from(messages)
      .where(and(isNotNull(messages.audio), or(
        inArray(MESSAGE_AUDIO_URL, ttsUrls),
        containsAny(sql`${messages.audio}->'others'`, ttsUrls.map(url => ({ url }))),
      )));
    for (const r of voiced) for (const file of audioFiles(r.audio)) mark(file.url);
  }
  return used;
}

/** 쓰는 곳이 없는 파일만 저장소에서 지운다. 지운 수와 남긴 수를 돌려준다 */
async function removeUnused(keys: string[]) {
  let removed = 0;
  let kept = 0;
  for (const batch of chunks(keys, CHECK_BATCH)) {
    const used = await usedKeys(batch);
    const unused = batch.filter((k) => !used.has(k));
    if (unused.length) await storage().remove(unused);
    removed += unused.length;
    kept += batch.length - unused.length;
  }
  return { removed, kept };
}

/**
 * 매일 정기 작업: 대기열의 파일·폴더를 저장소에서 지운다. 아직 쓰는 파일은 남기고 대기열에서만 뺀다.
 * 저장소 요청이 실패한 행은 실패 횟수를 올려 남기고(다음 날 새 행보다 뒤에 다시 시도), 다른 행은 계속 처리한다.
 */
export async function purgeStorageDeletions(limit = PURGE_ROWS) {
  const rows = await db
    .select({ key: storageDeletions.key })
    .from(storageDeletions)
    .where(sql`${storageDeletions.createdAt} <= now()`)
    .orderBy(asc(storageDeletions.attempts), asc(storageDeletions.createdAt))
    .limit(limit);
  const files = rows.map((r) => r.key).filter((k) => !k.endsWith("/"));
  const folders = rows.map((r) => r.key).filter((k) => k.endsWith("/"));
  const jobs: { keys: string[]; files: () => Promise<string[]> }[] = [
    ...chunks(files, CHECK_BATCH).map((batch) => ({ keys: batch, files: async () => batch })),
    ...folders.map((folder) => ({ keys: [folder], files: () => storage().list(folder) })),
  ];

  const result = { removed: 0, kept: 0, failed: 0 };
  for (const job of jobs) {
    try {
      const { removed, kept } = await removeUnused(await job.files());
      result.removed += removed;
      result.kept += kept;
      await db.delete(storageDeletions).where(inArray(storageDeletions.key, job.keys));
    } catch (err) {
      console.error("[storage-cleanup] 파일 삭제 실패", job.keys.slice(0, 3), err);
      result.failed += job.keys.length;
      await db
        .update(storageDeletions)
        .set({ attempts: sql`${storageDeletions.attempts} + 1` })
        .where(inArray(storageDeletions.key, job.keys));
    }
  }
  return result;
}

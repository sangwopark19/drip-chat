import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import type { Database } from "@/db";
import { publicGallery } from "@/lib/public-character";
import { storage } from "@/lib/storage";
import { approvedFile, artJoin, hashArt, ownArtKey, type ReviewedArt } from "./reviewed-art";
import type { WorkSource } from "@/db/mobile-access";
import { appSettings, characters, mobileCovers, user, workVersions } from "@/db/schema";
import { creatorAccess } from "@/lib/identity/policy";
import { aiPolicy } from "@/lib/mobile/ai-policy";
import { getConsents, mobileGate } from "@/lib/mobile/auth/consent";
import { lockFamily, type Principal } from "@/lib/mobile/auth/session";
import { liveAiAvailable } from "@/lib/mobile/web-ai";
import type { Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { mobileCoverId, mobileCoverUrl, type StudioData } from "@/lib/validation/mobile-studio";
import { notBlockedWork } from "./blocks";
import { inspectImage, sealMedia, unsealMedia } from "./media-live";
import { response } from "./start";
import { eligibleWork, MOBILE_POLICY } from "./works";

const file = z.strictObject({ bytes: z.base64().min(100).max(2_796_204) });
export const coverUrl = mobileCoverUrl;
export const coverId = mobileCoverId;

/** 저장·제출 시 현재 정책으로 검사한 본인 파일을 한 번에 잠가 회수와의 경합을 방지한다. */
export async function ownsStudioCovers(tx: Executor, userId: string, input: Pick<StudioData, "coverId" | "assets">) {
  const ids = [...(input.coverId ? [input.coverId] : []), ...(input.assets ?? []).map(asset => asset.coverId)];
  if (!ids.length) return true;
  if (new Set(ids).size !== ids.length) return false;
  const rows = await tx
    .select({ id: mobileCovers.id })
    .from(mobileCovers)
    .where(and(eq(mobileCovers.userId, userId), inArray(mobileCovers.id, ids), eq(mobileCovers.policy, MOBILE_POLICY)))
    .for("share");
  return rows.length === ids.length;
}

export async function normalizeCover(input: Buffer, limit = 2_097_152) {
  if (input.length > limit) throw Error("size");
  const image = sharp(input, { limitInputPixels: 20_000_000, failOn: "warning" });
  const info = await image.metadata();
  if (
    !["jpeg", "png", "webp"].includes(info.format) ||
    (info.pages ?? 1) !== 1 ||
    info.width < 160 ||
    info.height < 160
  )
    throw Error("format");
  return image
    .rotate()
    .resize(1280, 1600, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 88 })
    .toBuffer();
}

export async function uploadCover(req: Request, db: Database, p: Principal, userId: string) {
  if (p.realm !== "prod" || p.scope !== "member" || !(await liveAiAvailable())) return response(404, "unavailable");
  const policy = aiPolicy();
  if (!policy) return response(503, "unavailable");
  async function check(tx: Executor) {
    const [owner] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
    if (
      !owner ||
      !creatorAccess(owner).canCreateCharacter ||
      (await mobileGate(tx, userId, "image", p.platform)) ||
      !(await lockFamily(tx, p))
    )
      return null;
    return (await getConsents(tx, userId, p.platform)).find((v) => v.topic === "image" && v.action === "allow")?.rev ?? null;
  }
  const rev = await db.transaction(check);
  if (rev === null) return response(403, "consent_required");
  if (
    !(await rateLimit("feature:upload:" + userId, 120, 3600)) ||
    !(await rateLimit("mobile:cover:" + userId, 20, 86400))
  )
    return response(429, "rate_limited");
  const parsed = file.safeParse(await req.json());
  if (!parsed.success) return response(400, "invalid_input");
  const bytes = await normalizeCover(Buffer.from(parsed.data.bytes, "base64")).catch(() => null);
  if (!bytes) return response(400, "invalid_image");
  const id = randomUUID();
  const sealed = sealMedia({ coverId: id, userId, policy: MOBILE_POLICY }, bytes);
  try {
    await inspectImage(bytes, policy, { userId }, async () => {
      if ((await db.transaction(check)) !== rev) throw Error("restricted");
    });
  } catch {
    return response(422, "image_not_approved");
  }
  return db.transaction(async (tx) => {
    if ((await check(tx)) !== rev) return response(403, "consent_required");
    await tx.insert(mobileCovers).values({ id, userId, policy: MOBILE_POLICY, sealed });
    return response(200, { coverId: id });
  });
}

/** 웹에서 올린 공개 갤러리 그림. 관리자가 앱 승인 화면에서 보고 고르는 목록이다. */
export function webArt(source: WorkSource) {
  return publicGallery(source).galleryImages.filter((img) => ownArtKey(img.url, source.creatorId));
}

/** 관리자가 고른 그림의 지문을 만든다. 앱이 내보낼 수 없는 파일(동영상·움직이는 그림·깨진 파일)은 이름을 돌려준다. */
export async function stampArt(source: WorkSource, ids: string[]) {
  const picked = webArt(source).filter((img) => ids.includes(img.id));
  const files: ReviewedArt = [];
  const failed: string[] = [];
  for (let i = 0; i < picked.length; i += 4) {
    await Promise.all(
      picked.slice(i, i + 4).map(async ({ url, emotion }, n) => {
        const saved = await storage().get(ownArtKey(url, source.creatorId)!);
        const bytes = saved && (await normalizeCover(Buffer.from(saved.bytes), 8 * 1024 * 1024).catch(() => null));
        if (saved && bytes) files[i + n] = { id: randomUUID(), urlHash: hashArt(url), sha256: hashArt(saved.bytes) };
        else failed.push(emotion || `${i + n + 1}번째 그림`);
      }),
    );
  }
  return { files: files.filter(Boolean), failed };
}

const missing = () => new Response(null, { status: 404, headers: { "cache-control": "private, no-store" } });
function render(row: typeof mobileCovers.$inferSelect) {
  const bytes = unsealMedia({ coverId: row.id, userId: row.userId, policy: row.policy }, row.sealed);
  return sendImage(bytes);
}
function sendImage(bytes: Uint8Array) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "image/webp",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    },
  });
}

// 앱은 작품의 승인본에 연결된 이미지 또는 제작자 본인이 업로드한 파일만 읽는다.
export async function appCover(db: Database, id: string, viewer?: string, workId?: string) {
  if (!z.uuid().safeParse(id).success || (!workId && !viewer)) return missing();
  if (!workId && viewer) {
    const [row] = await db
      .select()
      .from(mobileCovers)
      .where(and(eq(mobileCovers.userId, viewer), eq(mobileCovers.id, id), eq(mobileCovers.policy, MOBILE_POLICY)));
    return row ? render(row) : missing();
  }
  if (!workId || !z.uuid().safeParse(workId).success) return missing();
  const [row] = await db
    .select({ cover: mobileCovers })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .innerJoin(mobileCovers, eq(mobileCovers.userId, characters.creatorId))
    .where(
      and(
        eligibleWork(viewer),
        eq(characters.id, workId),
        eq(mobileCovers.id, id),
        eq(mobileCovers.policy, MOBILE_POLICY),
        sql`exists (select 1 from jsonb_array_elements(${workVersions.source}->'images') picture
          where picture->>'url' = ${coverUrl(id)} and coalesce(picture->>'hidden', 'false') = 'false')`,
      ),
    );
  if (row) return render(row.cover);
  // 웹 공개 파일도 판마다 파일을 검토한 후에만 내보낸다. 저장소 주소나 동영상은 앱에 전달하지 않는다.
  const find = async () => {
    const [item] = await db.select({ source: workVersions.source, files: appSettings.value })
      .from(characters).innerJoin(workVersions, eq(workVersions.workId, characters.id))
      .innerJoin(appSettings, artJoin)
      .where(and(eligibleWork(viewer), eq(characters.id, workId)));
    if (!item) return;
    for (const img of publicGallery(item.source).galleryImages) {
      const file = approvedFile(img.url, item.source.creatorId, item.files);
      if (file?.id === id) return file;
    }
  };
  const file = await find();
  if (!file) return missing();
  const saved = await storage().get(file.key);
  if (!saved || saved.bytes.length > 8 * 1024 * 1024 || hashArt(saved.bytes) !== file.sha256) return missing();
  const bytes = await normalizeCover(Buffer.from(saved.bytes), 8 * 1024 * 1024).catch(() => null);
  if (!bytes || (await find())?.sha256 !== file.sha256) return missing();
  return sendImage(bytes);
}

export async function webCover(db: Database, id: string, viewer: { id: string; role: string } | null) {
  const [row] = await db
    .select()
    .from(mobileCovers)
    .where(and(eq(mobileCovers.id, id), eq(mobileCovers.policy, MOBILE_POLICY)));
  if (!row) return missing();
  if (viewer?.role !== "admin" && viewer?.id !== row.userId) {
    const [work] = await db
      .select({ id: characters.id })
      .from(characters)
      .where(
        and(
          eq(characters.creatorId, row.userId),
          eq(characters.isAdult, false),
          eq(characters.status, "published"),
          inArray(characters.visibility, ["public", "link"]),
          eq(characters.moderation, "ok"),
          eq(characters.reviewStatus, "approved"),
          viewer ? notBlockedWork(viewer.id) : undefined,
          sql`exists (select 1 from jsonb_array_elements(${characters.images}) picture
            where picture->>'url' = ${coverUrl(id)} and coalesce(picture->>'hidden', 'false') = 'false')`,
        ),
      )
      .limit(1);
    if (!work) return missing();
  }
  return render(row);
}

// 업로드 후 저장하지 않은 파일과 연결이 끊긴 파일을 소량씩 회수한다.
export async function pruneCovers(db: Database) {
  await db.execute(sql`delete from mobile_covers where id in (
    select c.id from mobile_covers c where c.created_at < now() - interval '24 hours'
      and not exists (select 1 from character_drafts d where d.user_id=c.user_id and (
        d.data->'_mobile'->'data'->>'coverId'=c.id::text
        or d.data->'_mobile'->'data'->'assets' @> jsonb_build_array(jsonb_build_object('coverId', c.id::text))
        or d.data->'images' @> jsonb_build_array(jsonb_build_object('url', '/files/mobile-cover/'||c.id||'.webp'))))
      and not exists (select 1 from characters w where w.creator_id=c.user_id
        and w.images @> jsonb_build_array(jsonb_build_object('url', '/files/mobile-cover/'||c.id||'.webp')))
      and not exists (select 1 from version_assets a where a.url='/files/mobile-cover/'||c.id||'.webp')
    order by c.created_at limit 100 for update skip locked)`);
}

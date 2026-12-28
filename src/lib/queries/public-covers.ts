import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, characters } from "@/db/schema";
import { coverImageUrl, notBlockedWhere, pairingPreferenceWhere, publicListingWhere } from "./characters";
import { canSeeAdult, type CurrentUser } from "@/lib/session";
import { storageKeyOf } from "@/lib/storage";

export const coverPrefix = "reviewedCover:";
export const coverApproval = z.strictObject({
  version: z.literal(1),
  stamp: z.string().regex(/^[a-f0-9]{64}$/),
  intro: z.string().trim().min(1).max(120).regex(/^[^<>\r\n]+$/),
});

export type PublicCover = { id: string; name: string; imageUrl: string; intro: string; isExclusive: boolean };

const fields = {
  id: characters.id, creatorId: characters.creatorId,
  name: characters.name, imageUrl: coverImageUrl, isExclusive: characters.isExclusive,
};
const approvedKey = sql`${coverPrefix} || ${characters.id}::text`;
type Candidate = { id: string; creatorId: string; name: string; imageUrl: string | null; isExclusive: boolean };

/** 저장소가 생성한 고유 파일 키와 제목을 함께 심사한다. 외부 이미지나 숨긴 원본은 대체하지 않는다. */
export function coverStamp(row: Omit<Candidate, "isExclusive">) {
  const key = row.imageUrl && storageKeyOf(row.imageUrl);
  if (!key || !row.name.trim() || !(key.startsWith(`u/${row.creatorId}/`) || key.startsWith(`gen/${row.creatorId}/`))) return null;
  return createHash("sha256").update(JSON.stringify([row.id, row.creatorId, row.name, row.imageUrl])).digest("hex");
}

export function publicCoverOf(row: Candidate, value: unknown): PublicCover | null {
  const approval = coverApproval.safeParse(value);
  if (!approval.success || !row.imageUrl || coverStamp(row) !== approval.data.stamp) return null;
  return { id: row.id, name: row.name, imageUrl: row.imageUrl, intro: approval.data.intro, isExclusive: row.isExclusive };
}

/** 원문 소개·태그·제작자·시나리오는 조회하지 않는다. 성인작 보기를 끈 인증 계정의 선택도 유지한다. */
export async function publicCovers(viewer: CurrentUser | null, visible: boolean, opts: { id?: string; pairing?: string } = {}) {
  if (!visible || canSeeAdult(viewer) || (viewer && (!viewer.adultContentVisible || viewer.adultVerifiedAt))) return [];
  await connection();
  const rows = await db.select({ ...fields, approval: appSettings.value })
    .from(characters).innerJoin(appSettings, eq(appSettings.key, approvedKey))
    .where(and(publicListingWhere(), eq(characters.isAdult, true), ...notBlockedWhere(viewer),
      opts.id ? eq(characters.id, opts.id) : pairingPreferenceWhere(opts.pairing)))
    .orderBy(desc(characters.publishedAt), characters.id);
  return rows.flatMap(row => publicCoverOf(row, row.approval) ?? []);
}

/** 심사 전이거나 제목·표지가 바뀌어 내려간 19세 작품 수. 심사하기 전에는 인증하지 않은 방문자에게 보이지 않는다. */
export async function pendingCoverCount() {
  await connection();
  const rows = await db.select({ ...fields, approval: appSettings.value })
    .from(characters).leftJoin(appSettings, eq(appSettings.key, approvedKey))
    .where(and(publicListingWhere(), eq(characters.isAdult, true)));
  return rows.filter(row => coverStamp(row) && !publicCoverOf(row, row.approval)).length;
}

export async function coverReviewList(admin: CurrentUser) {
  if (admin.role !== "admin" || !canSeeAdult(admin)) return [];
  await connection();
  const rows = await db.select({ ...fields, approval: appSettings.value, description: sql<string>`left(${characters.description}, 300)` })
    .from(characters).leftJoin(appSettings, eq(appSettings.key, approvedKey))
    .where(and(publicListingWhere(), eq(characters.isAdult, true)))
    .orderBy(desc(characters.publishedAt), characters.id);
  return rows.map(row => ({
    id: row.id, name: row.name, description: row.description,
    imageUrl: row.imageUrl, stamp: coverStamp(row), intro: publicCoverOf(row, row.approval)?.intro ?? "",
    hasReview: row.approval != null,
  }));
}

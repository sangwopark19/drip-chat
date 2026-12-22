"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { appSettings, characters } from "@/db/schema";
import { currentAdmin, logAdminAction, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { canSeeAdult } from "@/lib/session";
import { coverImageUrl, publicListingWhere } from "@/lib/queries/characters";
import { coverApproval, coverPrefix, coverStamp } from "@/lib/queries/public-covers";

export async function reviewPublicCover(id: string, review: { stamp: string; intro: string } | null) {
  const admin = await currentAdmin();
  if (!admin || !canSeeAdult(admin)) return fail(NOT_ADMIN);
  if (!z.uuid().safeParse(id).success) return fail("작품 번호를 확인해 주세요.");
  const key = coverPrefix + id.toLowerCase();
  const result = await db.transaction(async tx => {
    if (review === null) {
      await tx.delete(appSettings).where(eq(appSettings.key, key));
    } else {
      const parsed = coverApproval.safeParse({ ...review, version: 1 });
      if (!parsed.success) return fail("한 줄 소개와 표지를 확인해 주세요.");
      const [row] = await tx.select({ id: characters.id, name: characters.name, creatorId: characters.creatorId, imageUrl: coverImageUrl })
        .from(characters).where(and(eq(characters.id, id), eq(characters.isAdult, true), publicListingWhere())).for("share");
      if (!row || parsed.data.stamp !== coverStamp(row)) return fail("작품이 변경됐어요. 새로고침 후 다시 확인해 주세요.");
      await tx.insert(appSettings).values({ key, value: parsed.data })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: parsed.data } });
    }
    await logAdminAction(admin, "character", id, review ? "전체 이용가 표지와 소개 승인" : "공개 표지 내리기", "", tx);
    return ok(undefined);
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath(`/character/${id}`);
    revalidatePath("/admin/public-covers");
  }
  return result;
}

"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { appSettings, characters } from "@/db/schema";
import { currentAdmin, firstIssue, logAdminAction, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { publicListingWhere } from "@/lib/queries/characters";
import { homeArea, LINEUP_KEYS, homeLineupSchema, type HomeArea, type HomeLineup } from "@/lib/queries/home-lineup";
import { homeSources } from "@/lib/queries/home-sources";

export async function saveHomeLineup(input: HomeLineup, area: HomeArea = "home") {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (!homeArea.safeParse(area).success) return fail("편성할 영역을 확인해 주세요.");
  const parsed = homeLineupSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { opening, later, revision } = parsed.data;
  const ids = [...opening, ...later];
  const result = await db.transaction(async tx => {
    if (ids.length) {
      const eligible = await tx.select({ id: characters.id }).from(characters)
        .where(and(publicListingWhere(), inArray(characters.id, ids))).for("share");
      if (eligible.length !== ids.length) {
        return fail("공개가 중단됐거나 노출할 수 없는 작품이 있어요. 새로고침 후 목록을 확인해 주세요.");
      }
      if (area !== "home") {
        const { candidates } = await homeSources(new Date(), tx);
        const allowed = new Set(candidates[area]);
        if (ids.some(id => !allowed.has(id))) {
          return fail("참여 조건이나 노출 기간이 바뀐 작품이 있어요. 새로고침 후 대상 작품을 확인해 주세요.");
        }
      }
    }

    // 첫 저장도 포함해 편집을 시작한 시점과 같은 버전일 때만 두 목록을 함께 바꾼다.
    const value = { opening, later, revision: randomUUID() };
    const key = LINEUP_KEYS[area];
    const [saved] = revision === null
      ? await tx.insert(appSettings).values({ key, value }).onConflictDoNothing().returning({ key: appSettings.key })
      : await tx.update(appSettings).set({ value }).where(and(
        eq(appSettings.key, key), sql`${appSettings.value}->>'revision' = ${revision}`,
      )).returning({ key: appSettings.key });
    if (!saved) return fail("다른 곳에서 편성이 변경됐어요. 새로고침 후 최신 순서를 확인해 주세요.");
    const title = { home: "홈 캐릭터", christmas: "크리스마스 기획전", boost: "신작 부스트" }[area];
    await logAdminAction(admin, "setting", key, `${title} 편성`,
      `첫 화면 ${opening.length}편 · 더보기 이후 ${later.length}편`, tx);
    return ok(value);
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/admin/home-lineup");
  }
  return result;
}

import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { adminActions, mobileControls as t } from "@/db/schema";

export const rule = z
  .strictObject({
    platform: z.enum(["ios", "android"]),
    turns: z.boolean(),
    store: z.boolean(),
    ads: z.boolean(),
    revision: z.int().nonnegative(),
    recommendedBuild: z.int().positive().max(2147483647),
    minBuild: z.int().positive().max(2147483647),
  })
  .refine((x) => x.minBuild <= x.recommendedBuild);

export async function controls(platform: "ios" | "android") {
  const [row] = await db.select().from(t).where(eq(t.platform, platform));
  return row
    ? { ...row, platform }
    : { platform, minBuild: 1, recommendedBuild: 1, availableBuild: 1, turns: true, store: true, ads: false, revision: 0 };
}

export async function updateControl(actor: string, input: z.infer<typeof rule>, reason: string) {
  const parsed = rule.parse(input);
  const note = z.string().trim().min(1).max(200).parse(reason);
  return db.transaction(async (tx) => {
    const { platform, revision, ...values } = parsed;
    await tx.insert(t).values({ platform, revision: 0 }).onConflictDoNothing();
    const [was] = await tx.select().from(t).where(eq(t.platform, platform)).for("update");
    // 실제 설치 가능 증거는 따로 등록한다. 이 화면에서 스토어 가용 버전을 바꿀 수 없다.
    if (was.revision !== revision || parsed.minBuild > was.availableBuild) return false;
    const [now] = await tx
      .update(t)
      .set({ ...values, revision: sql`${t.revision}+1` })
      .where(and(eq(t.platform, platform), eq(t.revision, revision)))
      .returning();
    await tx
      .insert(adminActions)
      .values({
        adminId: actor,
        action: "mobile_control",
        targetType: "platform",
        targetId: platform,
        note: JSON.stringify({ was, now, note }),
      });
    return true;
  });
}

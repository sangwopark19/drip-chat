"use server";

import { stageLegacyWorks } from "@/lib/access/backfill";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { workVersions } from "@/db/schema";
import { stampArt } from "@/lib/access/covers";
import { reviewWork } from "@/lib/access/works";
import { currentAdmin, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { internalConfig } from "@/lib/mobile/environment";
import { isSuspended } from "@/lib/moderation-options";

export async function decideVersion(id: string, verdict: "approved" | "limited", reason: string, art: string[] = []) {
  await internalConfig();
  const actor = await currentAdmin();
  if (!actor || isSuspended(actor)) return fail(NOT_ADMIN);
  const command = z
    .strictObject({
      id: z.uuid(),
      verdict: z.enum(["approved", "limited"]),
      reason: z
        .string()
        .trim()
        .max(240)
        .min(verdict === "limited" ? 1 : 0),
      art: z.array(z.string().max(128)).max(500),
    })
    .safeParse({ id, verdict, reason, art });
  if (!command.success) return fail("판정과 사유를 확인해 주세요.");
  let files;
  if (verdict === "approved" && command.data.art.length) {
    const [version] = await db.select({ source: workVersions.source }).from(workVersions).where(eq(workVersions.id, id));
    if (!version) return fail("제출본을 찾지 못했어요.");
    const checked = await stampArt(version.source, command.data.art);
    if (checked.failed.length) return fail(`앱에 쓸 수 없는 그림이 있어요. 빼고 승인해 주세요: ${checked.failed.join(", ").slice(0, 200)}`);
    files = checked.files;
  }
  const updated = await reviewWork(db, id, verdict, command.data.reason || "일반 작품 확인", actor.id, files);
  refresh();
  return updated ? ok(undefined) : fail("원본이나 심사 상태가 바뀌었어요. 최신 제출본을 확인해 주세요.");
}

export async function stageExisting() {
  await internalConfig();
  const actor = await currentAdmin();
  if (!actor || isSuspended(actor)) return;
  await stageLegacyWorks(db, actor.id);
  refresh();
}

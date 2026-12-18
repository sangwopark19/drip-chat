"use server";

import { stageLegacyWorks } from "@/lib/access/backfill";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { reviewWork } from "@/lib/access/works";
import { currentAdmin, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { internalConfig } from "@/lib/mobile/environment";
import { isSuspended } from "@/lib/moderation-options";

export async function decideVersion(id: string, verdict: "approved" | "limited", reason: string) {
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
    })
    .safeParse({ id, verdict, reason });
  if (!command.success) return fail("판정과 사유를 확인해 주세요.");
  const updated = await reviewWork(db, id, verdict, command.data.reason || "일반 작품 확인", actor.id);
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

"use server";

import { measureTransfer } from "@/lib/analytics/guest-trials";
import { cookies } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { enterTrialRoom, GUEST_COOKIE, moveOtherTrials, recoveryCode } from "@/lib/guest/store";
import { isScene, type AdScene } from "@/lib/guest/scenes";

export async function joinTrial(input: { scene: AdScene } | { id: string; code?: string; measure?: boolean }) {
  const current = await getCurrentUser();
  if (!current) return { error: "expired" } as const;
  if ("id" in input) {
    const { id, code } = input;
    if (!z.uuid().safeParse(id).success) return { error: "expired" } as const;
    const token = (await cookies()).get(GUEST_COOKIE)?.value;
    let verifiedCode = false;
    if (code) {
      if (!/^\d{8}$/.test(code)) return { error: "incorrect" } as const;
      if (!await rateLimit("guest:code:" + id, 6, 600) || !await rateLimit("guest:account:" + current.id, 12, 600))
        return { error: "limited" } as const;
      verifiedCode = code === recoveryCode(id, (await auth.$context).secret);
      if (!verifiedCode) return { error: "incorrect" } as const;
    }
    const result = await enterTrialRoom(current.id, { id, token, verifiedCode });
    if ("roomId" in result) {
      const others = await moveOtherTrials(current.id, { id }).catch(() => (console.warn("[guest] 다른 작품 체험 이관 실패"), []));
      if (input.measure === true) for (const moved of [{ id, roomId: result.roomId }, ...others]) {
        await measureTransfer(moved.id, moved.roomId, current.id).catch(() => console.warn("[ads] 체험 이관 집계 실패"));
      }
    }
    return result;
  }
  if (!isScene(input.scene)) return { error: "blocked" } as const;
  return enterTrialRoom(current.id, { scene: input.scene });
}

"use server";

import { measureTransfer } from "@/lib/analytics/guest-trials";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { GUEST_PASS_COOKIE } from "@/lib/guest/pass";
import { enterTrialRoom, GUEST_COOKIE, guestPassIssued, moveOtherTrials, recoveryCode } from "@/lib/guest/store";
import { isScene, type AdScene } from "@/lib/guest/scenes";

export async function joinTrial(input: { scene: AdScene } | { id: string; code?: string; confirmed?: boolean; measure?: boolean }) {
  const current = await getCurrentUser();
  if (!current) return { error: "expired" } as const;
  if ("id" in input) {
    const { id, code } = input;
    if (!z.uuid().safeParse(id).success) return { error: "expired" } as const;
    const jar = await cookies();
    const token = jar.get(GUEST_COOKIE)?.value;
    let verifiedCode = false;
    if (code) {
      if (!/^\d{8}$/.test(code)) return { error: "incorrect" } as const;
      if (!await rateLimit("guest:code:" + id, 6, 600) || !await rateLimit("guest:account:" + current.id, 12, 600))
        return { error: "limited" } as const;
      verifiedCode = code === recoveryCode(id, (await auth.$context).secret);
      if (!verifiedCode) return { error: "incorrect" } as const;
    }
    let result = await enterTrialRoom(current.id, { id, token, verifiedCode });
    let carried = false;
    if ("error" in result && result.error === "code") {
      const issued = guestPassIssued(id, jar.get(GUEST_PASS_COOKIE)?.value, (await auth.$context).secret);
      if (issued) {
        // 표를 만든 뒤 로그인했으면 바로 잇는다. 이미 로그인돼 있던 브라우저는 남이 보낸 주소를 열었을 수도 있어 한 번 확인한다.
        const login = await auth.api.getSession({ headers: await headers(), query: { disableRefresh: true } });
        if (!input.confirmed && !(login && login.session.createdAt >= issued)) return { error: "confirm" } as const;
        result = await enterTrialRoom(current.id, { id, verifiedCode: true });
        carried = "roomId" in result;
      }
    }
    if ("error" in result) return result;
    const { roomId } = result;
    jar.delete(GUEST_PASS_COOKIE);
    const others = await moveOtherTrials(current.id, { id }).catch(() => (console.warn("[guest] 다른 작품 체험 이관 실패"), []));
    if (input.measure === true) for (const moved of [{ id, roomId }, ...others]) {
      await measureTransfer(moved.id, moved.roomId, current.id).catch(() => console.warn("[ads] 체험 이관 집계 실패"));
    }
    const joined = { ...result, carried };
    return joined;
  }
  if (!isScene(input.scene)) return { error: "blocked" } as const;
  return enterTrialRoom(current.id, { scene: input.scene });
}

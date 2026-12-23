"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { FirstPayError, firstPayConfig, firstPayEasyMethods, type FirstPayMethodStatus } from "@/lib/firstpay";
import { formatPayRoutes, parsePayRoutes, PAY_METHOD_LABEL, PAY_ROUTES, PAY_STAGE_LABEL, PAY_STAGES, payRouteKey, type PayRouteKey, type PayStage } from "@/lib/pay-methods";
import { tossStageReady } from "@/lib/pay-routing";
import { realPaymentsOpen } from "@/lib/payments";
import { getSetting, setSetting } from "@/lib/settings";
import { currentAdmin, firstIssue, logAdminAction, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const inputSchema = z.object({
  key: z.enum(PAY_ROUTES.map(payRouteKey) as [PayRouteKey, ...PayRouteKey[]]),
  stage: z.enum(PAY_STAGES),
  reason: z.string().trim().max(300, "메모는 300자 이하로 입력하세요"),
});

/**
 * 결제수단 하나를 끄거나 관리자만·모든 회원에게 연다. 다음 결제부터 바로 적용된다.
 * 열 때는 그 결제사로 실제 결제할 수 있는지 먼저 확인한다. 닫을 때는 확인하지 않아 결제사가 멈춰도 언제든 끌 수 있다.
 */
export async function savePayRoute(key: PayRouteKey, stage: PayStage, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = inputSchema.safeParse({ key, stage, reason });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const route = PAY_ROUTES.find((r) => payRouteKey(r) === parsed.data.key)!;
  const label = `${route.gateway === "toss" ? "토스페이먼츠" : "KPN 퍼스트페이"} ${PAY_METHOD_LABEL[route.method]}`;

  if (parsed.data.stage !== "off") {
    if (!realPaymentsOpen()) return fail("퍼스트페이 운영계 실결제가 켜져 있을 때만 열 수 있어요");
    if (route.gateway === "toss" && !tossStageReady(parsed.data.stage)) return fail("토스 라이브 키(TOSS_CLIENT_KEY, TOSS_SECRET_KEY)가 없거나 형식이 달라요. 서버 설정을 먼저 확인하세요");
    if (route.gateway === "firstpay") {
      try {
        const status = (await firstPayEasyMethods()).find((m) => m.method === route.method);
        if (!status?.contracted) return fail(`${label}: 아직 계약된 결제수단이 아니에요. KPN에 개통을 요청하세요`);
        if (!status.available) return fail(`${label}: 지금은 사용할 수 없는 상태예요. KPN에 확인하세요`);
      } catch (err) {
        return fail(err instanceof FirstPayError ? err.message : "퍼스트페이에서 계약한 결제수단을 확인하지 못했어요");
      }
    }
  }

  const stages = parsePayRoutes(await getSetting("payRoutes"));
  const before = stages[parsed.data.key] ?? "off";
  if (before === parsed.data.stage) {
    refresh();
    return fail(`이미 ${PAY_STAGE_LABEL[before]} 상태예요`);
  }
  // 기록을 남기지 못하면 설정도 바꾸지 않는다.
  await db.transaction(async (tx) => {
    await setSetting("payRoutes", formatPayRoutes({ ...stages, [parsed.data.key]: parsed.data.stage }), tx);
    await logAdminAction(admin, "setting", "payRoutes", `${label}: ${PAY_STAGE_LABEL[before]} → ${PAY_STAGE_LABEL[parsed.data.stage]}`, parsed.data.reason, tx);
  });
  refresh();
  return ok(undefined);
}

/** 퍼스트페이에 계약된 간편결제 확인. 결제하지 않는 조회다. */
export async function checkFirstPayMethods(): Promise<ActionResult<{ live: boolean; methods: FirstPayMethodStatus[] }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const config = firstPayConfig();
  if (!config) return fail("퍼스트페이 가맹점 설정이 없어요");
  try {
    return ok({ live: config.live, methods: await firstPayEasyMethods() });
  } catch (err) {
    return fail(err instanceof FirstPayError ? err.message : "퍼스트페이에서 계약한 결제수단을 확인하지 못했어요");
  }
}

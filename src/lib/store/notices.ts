import "server-only";
import { z } from "zod";
import { VerificationException, VerificationStatus } from "@apple/app-store-server-library";
import { errors } from "jose";
import { serverConfig } from "@/lib/mobile/environment";
import { enqueueStore, liveContext, reviewContext } from "./inbox";
import { app, appleApi, playApi, playToken, verifyPlayPush } from "./providers";

async function read(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw Error("store_proof");
  const reader = request.body?.getReader();
  if (!reader) throw Error("store_proof");
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    n += chunk.value.byteLength;
    if (n > 128 * 1024) {
      await reader.cancel();
      throw Error("store_proof");
    }
    parts.push(chunk.value);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
}

export async function appleNotice(
  input: unknown,
  sandbox = false,
): Promise<{ id: string; kind: string; proof: string | null; sandbox: boolean }> {
  const { signedPayload } = z.strictObject({ signedPayload: z.string().min(1) }).parse(input);
  const { verifier, appAppleId } = appleApi(sandbox);
  let payload;
  try {
    payload = await verifier.verifyAndDecodeNotification(signedPayload);
  } catch (error) {
    // Sandbox의 TEST에는 숫자 앱 ID가 없을 수 있다. Apple SDK는 환경보다 앱 ID를 먼저 검사한다.
    // 첫 검증의 결과를 재사용하지 않고 Sandbox에서 서명·인증서·번들·환경을 모두 다시 검증한다.
    if (
      !sandbox && error instanceof VerificationException &&
      (error.status === VerificationStatus.INVALID_ENVIRONMENT || error.status === VerificationStatus.INVALID_APP_IDENTIFIER)
    ) return appleNotice(input, true);
    throw error;
  }
  if (sandbox && payload.data?.appAppleId !== undefined && payload.data.appAppleId !== appAppleId) {
    throw new VerificationException(VerificationStatus.INVALID_APP_IDENTIFIER);
  }
  const id = z.uuid().parse(payload.notificationUUID);
  const kind = z
    .enum(["TEST", "ONE_TIME_CHARGE", "REFUND", "REFUND_REVERSED", "REFUND_DECLINED", "CONSUMPTION_REQUEST"])
    .parse(payload.notificationType);
  if (kind === "TEST") return { id, kind, sandbox, proof: null };
  const proof = z.string().min(1).max(65536).parse(payload.data?.signedTransactionInfo);
  await verifier.verifyAndDecodeTransaction(proof);
  // 이용정보 제공에는 추가 동의가 필요하다. 요청을 환불로 해석하거나 외부에 데이터를 보내지 않는다.
  return { id, kind, sandbox, proof: kind === "CONSUMPTION_REQUEST" || kind === "REFUND_DECLINED" ? null : proof };
}
export function playNotice(input: unknown, subscription: string) {
  const envelope = z
    .object({
      subscription: z.literal(subscription),
      message: z.object({ messageId: z.string().regex(/^\d+$/), data: z.base64().min(4) }),
    })
    .parse(input);
  const id = envelope.message.messageId;
  const notice = z
    .object({
      packageName: z.literal(app),
      testNotification: z.object({}).optional(),
      oneTimeProductNotification: z
        .object({ notificationType: z.union([z.literal(1), z.literal(2)]), purchaseToken: playToken })
        .optional(),
      voidedPurchaseNotification: z.object({ productType: z.literal(2), purchaseToken: playToken }).optional(),
    })
    .parse(JSON.parse(Buffer.from(envelope.message.data, "base64").toString("utf8")));
  const { testNotification: test, oneTimeProductNotification: one, voidedPurchaseNotification: voided } = notice;
  if ([test, one, voided].filter(Boolean).length !== 1) throw Error("store_proof");
  if (one) return { id, kind: one.notificationType === 1 ? "PURCHASED" : "CANCELED", proof: one.purchaseToken };
  if (voided) return { id, kind: "VOIDED", proof: voided.purchaseToken };
  return { id, kind: "TEST", proof: null };
}

// 이 함수는 공급자 서명 및 앱 식별자를 확인한 뒤에만 호출한다.
// Play 시험 알림에는 구매 토큰이 없다. 실제 거래를 시험 원장에 기록하거나 성공으로 응답하지 않는다.
export function noticeRealm(prelaunch: boolean, sandbox: boolean, kind: string) {
  if (sandbox || (prelaunch && kind === "TEST")) return "review";
  if (prelaunch) throw Error("store_closed");
  return "prod";
}

export async function receiveStoreNotice(request: Request, store: "apple" | "play") {
  const respond = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  try {
    const config = await serverConfig(request.headers.get("host"));
    if (store === "play") await verifyPlayPush(request, config.host);
    const input = await read(request);
    const notice =
      store === "apple"
        ? await appleNotice(input)
        : playNotice(
            input,
            z
              .string()
              .regex(/^projects\/[^/]+\/subscriptions\/[^/]+$/)
              .parse(process.env.MOBILE_PLAY_SUBSCRIPTION),
          );
    const sandbox =
      "sandbox" in notice ? notice.sandbox : !!notice.proof && (await (await playApi()).sandbox(notice.proof));
    const realm = noticeRealm(!!process.env.MOBILE_PRELAUNCH_CONFIG, sandbox, notice.kind);
    const context = realm === "review" ? await reviewContext(config) : liveContext(config);
    await enqueueStore(context, store, notice.kind, notice.id, notice.proof);
    return respond(204);
  } catch (error) {
    if (error instanceof VerificationException && error.status !== VerificationStatus.RETRYABLE_VERIFICATION_FAILURE)
      return respond(403);
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) return respond(403);
    if (
      error instanceof SyntaxError ||
      error instanceof z.ZodError ||
      (error instanceof Error && error.message === "store_proof")
    )
      return respond(400);
    return respond(503);
  }
}

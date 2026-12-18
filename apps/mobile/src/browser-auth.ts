import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync, randomUUID } from "expo-crypto";
import { Alert, Linking } from "react-native";
import { z } from "zod";
import { call, login, origin, production } from "./client";
import { browserCode } from "./policy";

export const socialLabels = { kakao: "카카오", google: "Google", apple: "Apple" };
export type Provider = keyof typeof socialLabels;
type Payout = { amount: number; net?: number; confirmRef: string; key: string };
type Command =
  | { purpose: "restore" | "withdrawal" | "revoke_all"; reason: string }
  | { purpose: "payout"; reason: string; ticket: Payout };
type Action =
  | { provider: Provider; link?: true; signup?: boolean; command?: Command }
  | { identity: "app_age" | "creator" | "payout" };
type Pending = { action: Action; verifier: string; state: string; flow: string; expiresAt: string };
let pending: Pending | undefined;

export async function challenge() {
  const verifier = randomUUID() + randomUUID();
  const encoded = await digestStringAsync(CryptoDigestAlgorithm.SHA256, verifier, { encoding: CryptoEncoding.BASE64 });
  return { verifier, challenge: encoded.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "") };
}

export function cancelBrowser() {
  pending = undefined;
}
export async function openBrowser(action: Action) {
  if (!production) throw Error("restricted");
  cancelBrowser();
  const keys = await challenge();
  const state = randomUUID();
  const input =
    "identity" in action
      ? { purpose: action.identity }
      : {
          provider: action.provider,
          link: action.link,
          command: action.command ? { purpose: action.command.purpose, reason: action.command.reason } : undefined,
          consents: action.signup ? { age: true, terms: true, privacy: true } : undefined,
        };
  const reply = await call("identity" in action ? "/identity/start" : "/auth/start", {
    ...input,
    challenge: keys.challenge,
    state,
  });
  const { flow, expiresAt, authorizeUrl } = z
    .object({
      flow: z.string().regex(/^[\w-]{43}$/),
      expiresAt: z.iso.datetime(),
      authorizeUrl: z.string(),
    })
    .parse(reply);
  const start = origin + "/api/mobile/browser/start/";
  if (!authorizeUrl.startsWith(start) || !/^[\w-]{43}$/.test(authorizeUrl.slice(start.length)))
    throw Error("restricted");
  pending = { action, flow, expiresAt, state, verifier: keys.verifier };
  try {
    await Linking.openURL(authorizeUrl);
  } catch {
    if (pending?.state === state) cancelBrowser();
    throw Error("unavailable");
  }
}

export function takeReturn(value: string) {
  if (!pending || !production) return null;
  const code = browserCode(value, origin, pending.state);
  if (!code) return null;
  const { action, flow, verifier, state, expiresAt } = pending;
  cancelBrowser();
  return { action, expiresAt, exchange: { code, flow, verifier, state } };
}

type BrowserResult = NonNullable<ReturnType<typeof takeReturn>>;
function confirmCommand(command: Command) {
  let title = "모든 기기에서 로그아웃할까요?";
  let note = "다시 이용하려면 로그인해야 해요.";
  if (command.purpose === "payout") {
    title = command.ticket.amount.toLocaleString() + " 플로린 정산을 신청할까요?";
    note = "예상 지급액은 " + (command.ticket.net ?? 0).toLocaleString() + "원이에요.";
  } else if (command.purpose === "restore") {
    title = "탈퇴를 철회할까요?";
    note = "등록 카드와 광고 수신 동의는 복원되지 않아요.";
  } else if (command.purpose === "withdrawal") {
    title = "계정 탈퇴를 신청할까요?";
    note =
      "모든 기기에서 로그아웃되고 30일 뒤 계정과 대화가 삭제돼요. 잔액과 수익은 자동으로 환불되거나 지급되지 않아요.";
  }
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      title,
      note,
      [
        { text: "취소", style: "cancel", onPress: () => resolve(false) },
        {
          text: "확인",
          style: command.purpose === "withdrawal" ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: false },
    ),
  );
}

export async function finishBrowser({ action, exchange, expiresAt }: BrowserResult, live: () => boolean) {
  if (!live() || Date.parse(expiresAt) <= Date.now()) throw Error("expired_ticket");
  if ("identity" in action) {
    const { flow, ...proof } = exchange;
    const reply = await call("/identity/" + flow + "/complete", { ...proof, decision: "approve" });
    const result = z.object({ result: z.string() }).parse(reply).result;
    const messages: Record<string, string> = {
      verified: "본인확인을 마쳤어요.",
      cancelled: "본인확인을 취소했어요.",
      minor: "이 기능의 연령 조건을 충족하지 않아요.",
      duplicate: "다른 계정에서 확인한 명의예요.",
      processing: "처리 중이에요. 잠시 뒤 다시 확인해 주세요.",
      mismatch: "이전에 확인한 명의와 달라요.",
    };
    return { message: messages[result] ?? "본인확인을 다시 진행해 주세요." };
  }
  if (!action.command && !action.link) return { auth: await login(exchange, "/auth/exchange") };
  const response = await call("/auth/exchange", exchange);
  if (action.link) {
    z.object({ linked: z.literal(true) }).parse(response);
    return { message: "로그인 계정을 연결했어요." };
  }
  const command = action.command;
  const { reauth } = z.object({ reauth: z.string() }).parse(response);
  if (!command || !live() || !(await confirmCommand(command)) || !live()) return null;
  if (command.purpose === "payout") {
    const { amount, confirmRef, key } = command.ticket;
    await call("/payouts", { type: "payout", stars: amount, confirmRef, reauth }, "POST", key);
    return { message: "정산을 신청했어요. 신청 내역에서 확인해 주세요." };
  }
  const { purpose, reason } = command;
  const revoke = purpose === "revoke_all";
  await call(revoke ? "/auth/revoke" : purpose === "restore" ? "/withdrawal/restore" : "/me/withdrawal", {
    reauth,
    reason,
    ...(revoke ? { scope: "all" } : {}),
  });
  return {
    signOut: true,
    message: revoke
      ? "모든 기기에서 로그아웃했어요."
      : purpose === "restore"
        ? "탈퇴를 철회했어요. 다시 로그인해 주세요."
        : "탈퇴를 신청했어요. 30일 안에 다시 로그인해 철회할 수 있어요.",
  };
}

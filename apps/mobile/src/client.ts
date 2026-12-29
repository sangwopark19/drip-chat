import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { File, Paths } from "expo-file-system";
import { getRandomBytes, randomUUID } from "expo-crypto";
import { result, session } from "@areun/mobile-contracts";
import { z } from "zod";
import { SessionQueue, uuid7 } from "./policy";

export const production = process.env.EXPO_PUBLIC_AREUN_PROFILE === "production";
export const origin = process.env.EXPO_PUBLIC_AREUN_PROFILE === "production" ? "https://m.areun.ai" : "http://127.0.0.1:3817";
export const buildNumber = process.env.EXPO_PUBLIC_AREUN_PROFILE === "production" ? Number(process.env.EXPO_PUBLIC_AREUN_BUILD) : 1;
type Session = z.infer<typeof session>;
const persist = z.object({
  installProof: z.string(),
  refresh: z.string().optional(),
  revokeToken: z.string().optional(),
  rotationKey: z.string().optional(),
  pending: z.boolean().optional(),
});
type Auth = z.infer<typeof persist>;
const key = process.env.EXPO_PUBLIC_AREUN_PROFILE === "production" ? "areun.auth" : "areun.dev.auth";
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const vault = {
  read: async () => {
    const value = await SecureStore.getItemAsync(key);
    return value ? persist.parse(JSON.parse(value)) : null;
  },
  write: (value: Auth) => SecureStore.setItemAsync(key, JSON.stringify(value), options),
};
let current: Session | null = null;
const queue = new SessionQueue<Session>();
let expired: (() => void) | undefined;
export function onExpired(fn: () => void) {
  expired = fn;
  return () => {
    if (expired === fn) expired = undefined;
  };
}
function failAuth(error: unknown, epoch: number, auth?: Session): never {
  if (error instanceof Error && error.message === "expired" && epoch === queue.version && (!auth || current === auth)) {
    current = null;
    expired?.();
  }
  throw error;
}
let writeQueue = Promise.resolve();
function store(auth: Auth, epoch: number) {
  writeQueue = writeQueue.catch(() => {}).then(() => (epoch === queue.version ? vault.write(auth) : undefined));
  return writeQueue;
}
async function send(path: string, body?: unknown, method = body ? "POST" : "GET", access?: string, id?: string) {
  const res = await fetch(origin + "/api/mobile/v1" + path, {
    method,
    credentials: "omit",
    redirect: "error",
    headers: {
      "X-Contract": "1",
      "X-App-Build": String(buildNumber),
      ...(method === "GET" && (path === "/me/withdrawal" || path === "/withdrawal")
        ? { "X-Withdrawal-Info": "2" }
        : {}),
      "X-App-Id": process.env.EXPO_PUBLIC_AREUN_PROFILE === "production" ? "ai.areun.mobile" : "ai.areun.mobile.dev",
      "Content-Type": "application/json",
      ...(access ? { Authorization: "Bearer " + access } : {}),
      ...(id ? { "Idempotency-Key": id } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const reply = result(z.unknown()).parse(await res.json());
  if ("error" in reply) throw Error(reply.error.code);
  return reply.data;
}
async function accept(reply: unknown, previous: Auth | null, epoch: number) {
  const parsed = session.parse(reply);
  const installProof = parsed.installProof ?? previous?.installProof;
  if (!installProof || queue.version !== epoch) throw Error("expired");
  await store({ installProof, refresh: parsed.refresh, revokeToken: parsed.revokeToken ?? previous?.revokeToken }, epoch);
  if (queue.version !== epoch) throw Error("expired");
  current = parsed;
  return current;
}
// iOS 재설치 뒤 남은 키체인 자격은 잠금이나 세션 갱신에 사용하지 않는다.
let preparing: Promise<void> | undefined;
export function prepareInstallation() {
  preparing ??= initializeInstallation().finally(() => { preparing = undefined; });
  return preparing;
}
async function initializeInstallation() {
  const marker = new File(Paths.document, "areun-install");
  if (!marker.exists) {
    const previous = await vault.read();
    if (previous?.revokeToken) await send("/auth/revoke", { revokeToken: previous.revokeToken });
    await SecureStore.deleteItemAsync(key);
    await SecureStore.deleteItemAsync("areun.lock");
    marker.create();
  }
}
async function renew(epoch: number) {
  await prepareInstallation();
  let old = await vault.read();
  queue.check(epoch);
  if (old?.pending && old.revokeToken) {
    await send("/auth/revoke", { revokeToken: old.revokeToken });
    queue.check(epoch);
    old = { installProof: old.installProof };
  }
  if (old?.refresh) {
    const rotationKey = old.rotationKey ?? randomUUID();
    await store({ ...old, rotationKey }, epoch);
    queue.check(epoch);
    return accept(
      await send("/auth/refresh", { refresh: old.refresh, rotationKey, installProof: old.installProof }),
      old,
      epoch,
    );
  }
  const bootstrap = (installProof?: string) =>
    send("/bootstrap", { installProof, nonce: randomUUID(), platform: Platform.OS, build: buildNumber, bridgeVersions: [1] });
  try {
    return await accept(await bootstrap(old?.installProof), old, epoch);
  } catch (err) {
    if (!(err instanceof Error) || err.message !== "expired" || epoch !== queue.version) throw err;
  }
  return accept(await bootstrap(), null, epoch);
}
export function refresh() {
  return queue.refresh((epoch) => renew(epoch).catch((error) => failAuth(error, epoch)));
}
export async function call(path: string, body?: unknown, method?: string, key?: string): Promise<unknown> {
  const epoch = queue.version;
  const auth = current && Date.parse(current.expiresAt) > Date.now() + 5000 ? current : await refresh();
  queue.check(epoch);
  try {
    const data = await send(path, body, method, auth.access, key ?? (body ? uuid7(getRandomBytes(16)) : undefined));
    queue.check(epoch);
    if (current?.epoch !== auth.epoch) throw Error("expired");
    return data;
  } catch (error) {
    return failAuth(error, epoch, auth);
  }
}
export function login(body: unknown, path = "/auth/email") {
  return queue.transition(async (epoch) => {
    try {
      const guest = current && Date.parse(current.expiresAt) > Date.now() + 5000 ? current : await renew(epoch);
      if (guest.scope !== "guest") throw Error("restricted");
      const previous = await vault.read();
      queue.check(epoch);
      const result = await send(path, body, "POST", guest.access, uuid7(getRandomBytes(16)));
      return await accept(result, previous, epoch);
    } catch (error) {
      return failAuth(error, epoch);
    }
  });
}
export function logout() {
  current = null;
  return queue.clear(async (epoch) => {
    await writeQueue.catch(() => {});
    const old = await vault.read();
    if (old) await store({ installProof: old.installProof, revokeToken: old.revokeToken, pending: true }, epoch);
    await SecureStore.deleteItemAsync("areun.lock");
  });
}

// 화면을 연 계정과 같은 세대에서만 일회권을 전달한다. 게스트는 갱신 토큰이 없어 설치 증명으로만 재발급한다.
export function bindViewSession() {
  const version = queue.version;
  const scope = current?.scope;
  const epoch = current?.epoch;
  const live = () =>
    queue.version === version &&
    scope === current?.scope &&
    (scope === "guest" || (scope === "member" && epoch === current?.epoch));
  return {
    live,
    async issue(body: unknown, renew: boolean) {
      if (!live()) throw Error("expired");
      if (renew && scope === "guest") await refresh();
      if (!live()) throw Error("expired");
      const data = await call("/views", body);
      const { ticket } = z.object({ ticket: z.string().min(1) }).parse(data);
      if (!live() || !current) throw Error("expired");
      return { ticket, sessionEpoch: current.epoch, guest: scope === "guest" };
    },
  };
}

// 브라우저에서 돌아온 게스트에게 새 세대를 발급하면 교환권과 선택한 장면이 함께 무효화된다.
export function resumeSession() {
  return current?.scope === "guest" && Date.parse(current.expiresAt) > Date.now() + 5000
    ? Promise.resolve(current)
    : refresh();
}

// 보호 이미지 주소와 인증 헤더를 네이티브 이미지 캐시에 맡기지 않는다.
export async function roomCover(workId: string, id: string, signal: AbortSignal) {
  const epoch = queue.version;
  const auth = current && Date.parse(current.expiresAt) > Date.now() + 5000 ? current : await refresh();
  queue.check(epoch);
  const res = await fetch(origin + "/api/mobile/v1/works/" + workId + "/cover/" + id, {
    credentials: "omit", redirect: "error", cache: "no-store", signal,
    headers: { "X-Contract":"1", "X-App-Build":String(buildNumber), "X-App-Id":production?"ai.areun.mobile":"ai.areun.mobile.dev", Authorization:"Bearer "+auth.access },
  });
  if (!res.ok || res.headers.get("content-type") !== "image/webp") throw Error("cover");
  const blob = await res.blob();
  const data = await new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error("cover"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
  queue.check(epoch);
  return data;
}

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { consentEvents, messages } from "@/db/schema";
import { mobileRequest } from "./http";
import { local, prepareLocal, reader, webFixture } from "../../../scripts/mobile/local";

for (const key of Object.keys(process.env))
  if (/^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_)/.test(key))
    delete process.env[key];
Object.assign(process.env, {
  PGLITE_DIR: "memory://",
  MOBILE_CONFIG: JSON.stringify(local),
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
});

type Platform = "ios" | "android";
const tokens = {} as Record<Platform, string>;
const pending: Promise<unknown>[] = [];
let userId = "", roomId = "";

async function call(token: string, path: string, body?: unknown, method = body ? "POST" : "GET", headers: Record<string, string> = {}) {
  const res = await mobileRequest(new Request("http://" + local.host + "/api/mobile/v1" + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: { host: local.host, "x-app-build": "1", "x-contract": "1", "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}), ...headers },
  }), (p) => pending.push(p));
  const json = await res.json();
  return { status: res.status, code: json.error?.code, data: json.data };
}
const consents = async (platform: Platform) => (await call(tokens[platform], "/consents")).data.items as { topic: string; action: string | null; rev: number; manifestHash: string }[];
async function send(platform: Platform) {
  const { data } = await call(tokens[platform], "/rooms/" + roomId);
  const sent = await call(tokens[platform], "/rooms/" + roomId + "/turns", {
    generationId: "g-" + randomUUID(), kind: "submit", contextRev: data.seq, message: { id: randomUUID(), text: "오늘은 비가 오네." },
  }, "POST", { "idempotency-key": randomUUID() });
  await Promise.all(pending);
  return sent;
}

before(async () => {
  await prepareLocal();
  ({ userId, roomId } = await webFixture());
  for (const platform of ["ios", "android"] as const) {
    const guest = await call("", "/bootstrap", { platform, build: 1, nonce: randomUUID(), bridgeVersions: [1] });
    tokens[platform] = (await call(guest.data.access, "/auth/email", { mode: "login", ...reader })).data.access;
  }
  await call(tokens.ios, "/me/age", { band: "19_plus", rev: 0 }, "PUT");
});
after(async () => {
  await Promise.all(pending);
  await closeDb();
});

test("같은 회원이라도 Android는 동의 화면 없이 바로 보내고, iOS는 동의한 뒤에 보낸다", async () => {
  assert.deepEqual((await consents("android")).slice(0, 3).map((v) => v.action), ["allow", "allow", "allow"]);
  assert.deepEqual((await consents("ios")).slice(0, 3).map((v) => v.action), [null, null, null]);

  assert.equal((await send("ios")).code, "consent_required");
  const before = await db.$count(messages, eq(messages.roomId, roomId));
  assert.ok((await send("android")).status < 300);
  assert.equal(await db.$count(messages, eq(messages.roomId, roomId)), before + 2);
  // 받지 않은 동의는 남기지 않으므로 iOS는 여전히 묻는다.
  assert.equal(await db.$count(consentEvents, eq(consentEvents.userId, userId)), 0);
  assert.equal((await send("ios")).code, "consent_required");

  const [chat] = await consents("ios");
  assert.equal((await call(tokens.ios, "/consents/chat_memory", { rev: chat.rev, manifestHash: chat.manifestHash, action: "allow" }, "PUT")).status, 200);
  assert.ok((await send("ios")).status < 300);
});

test("설정에서 끈 기능은 두 기종 모두 막는다", async () => {
  const [chat] = await consents("android");
  assert.equal((await call(tokens.android, "/consents/chat_memory", { rev: chat.rev, manifestHash: chat.manifestHash, action: "revoke" }, "PUT")).status, 200);
  for (const platform of ["ios", "android"] as const) {
    assert.equal((await consents(platform))[0].action, "revoke");
    assert.equal((await send(platform)).code, "consent_required");
  }
});

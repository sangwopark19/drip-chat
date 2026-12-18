import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { consents, profile, recent, result, session, turn } from "@areun/mobile-contracts";
import { reader } from "./local";

// 합성 독자 전용. 외부 주소·인증 정보·리다이렉션을 입력받지 않는다.
const web = "http://localhost:3817";
const app = "http://127.0.0.1:3817/api/mobile/v1";
const json = { "content-type": "application/json" };
const room = z.object({
  seq: z.int(),
  base: z.int(),
  memory: z.string(),
  messages: z.array(z.object({ id: z.string(), text: z.string(), role: z.string() })),
});
const wallet = z.object({ paid: z.int() });
const command = z.object({
  status: z.string(),
  messageId: z.string().nullish(),
  receipt: z.object({ net: z.int() }).nullish(),
});
const accepted = z.object({ duplicate: z.boolean(), generationId: z.string() });

async function client(platform: "ios" | "android") {
  let access = "";
  async function api<T extends z.ZodType>(path: string, schema: T, body?: unknown, key?: string) {
    const res = await fetch(app + path, {
      method: body ? (path.startsWith("/consents/") || path === "/me/age" ? "PUT" : "POST") : "GET",
      headers: {
        ...json,
        "x-contract": "1",
        "x-app-build": "1",
        ...(access && { authorization: "Bearer " + access }),
        ...(key && { "idempotency-key": key }),
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    const record = result(z.unknown()).parse(await res.json());
    if ("error" in record) throw Error(record.error.code);
    assert.ok(res.ok);
    return schema.parse(record.data);
  }
  const guest = await api("/bootstrap", session, { platform, build: 1, nonce: randomUUID(), bridgeVersions: [1] });
  access = guest.access;
  const member = await api("/auth/email", session, { mode: "login", ...reader });
  assert.equal(member.scope, "member");
  access = member.access;
  return {
    api,
    async close() {
      const res = await fetch(app + "/auth/revoke", {
        method: "POST",
        headers: { ...json, "x-contract": "1", "x-app-build": "1" },
        body: JSON.stringify({ revokeToken: member.revokeToken }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      assert.equal(res.status, 204);
    },
  };
}
async function run() {
  const ios = await client("ios");
  const clean = [ios.close];
  try {
    const { api } = ios;
    const age = await api("/me", profile);
    if (!age.band && !age.rev) await api("/me/age", profile, { band: "19_plus", rev: 0 });
    else assert.ok(age.canAct);
    const choice = (await api("/consents", consents)).items.find((item) => item.topic === "chat_memory");
    assert.ok(choice);
    assert.deepEqual(choice.recipients, ["기기 시험용 모의 AI"]);
    if (choice.rev === 0 && choice.action === null)
      await api("/consents/chat_memory", z.unknown(), { manifestHash: choice.manifestHash, action: "allow", rev: 0 });
    else assert.equal(choice.action, "allow", "기존 거부·철회는 그대로 유지합니다.");
    const item = (await api("/rooms", recent)).items.find((r) => r.title === "토요일의 책방");
    assert.ok(item && !item.activeGeneration);
    const path = "/rooms/" + item.roomId;
    const initial = await api(path, room);
    assert.equal(initial.memory, "우리는 토요일마다 파란 책갈피를 교환해.");
    assert.equal(initial.base, 60);
    const before = (await api("/wallet", wallet)).paid;
    assert.ok(before >= 120);
    const options = { redirect: "error" as const, method: "POST", headers: { ...json, origin: web } };
    const login = await fetch(web + "/api/auth/sign-in/email", {
      ...options,
      body: JSON.stringify(reader),
      signal: AbortSignal.timeout(30000),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
    assert.ok(cookie);
    clean.push(async () => {
      const end = await fetch(web + "/api/auth/sign-out", {
        ...options,
        headers: { ...options.headers, cookie },
        body: "{}",
        signal: AbortSignal.timeout(15000),
      });
      assert.ok(end.ok);
    });
    const message = { id: randomUUID(), text: "오늘은 어떤 책을 읽어 볼까?" };
    const response = await fetch(web + "/api/chat", {
      ...options,
      headers: { ...options.headers, cookie },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        roomId: item.roomId,
        generationId: "g-" + randomUUID(),
        trigger: "submit-message",
        message,
      }),
    });
    assert.equal(response.status, 200);
    assert.ok((await response.text()).includes("data-end"));
    const shared = await api(path, room);
    assert.equal(shared.messages.length, initial.messages.length + 2);
    assert.equal(shared.messages.at(-2)?.id, message.id);
    const middle = (await api("/wallet", wallet)).paid;
    assert.equal(middle, before - 60);

    const key = randomUUID();
    const input = turn.parse({
      kind: "submit",
      generationId: "g-" + randomUUID(),
      contextRev: shared.seq,
      message: { id: randomUUID(), text: "우리 약속 기억해?" },
    });
    const first = await api(path + "/turns", accepted, input, key);
    assert.equal(first.duplicate, false);
    // 응답 폴링을 이어가지 않고 독립 세션의 최근 목록과 같은 키로 복귀한다.
    const android = await client("android");
    clean.push(android.close);
    const resume = android.api;
    assert.equal((await resume("/rooms", recent)).items[0]?.roomId, item.roomId);
    const retry = await resume(path + "/turns", accepted, input, key);
    assert.ok(retry.duplicate && retry.generationId === first.generationId);
    let saved = await resume("/commands/" + key, command);
    for (let i = 0; i < 60 && saved.status !== "done" && saved.status !== "failed"; i++) {
      await wait(200);
      saved = await resume("/commands/" + key, command);
    }
    assert.equal(saved.status, "done");
    assert.equal(saved.receipt?.net, 60);
    const restored = await resume(path, room);
    const balance = (await resume("/wallet", wallet)).paid;
    assert.equal(restored.messages.length, shared.messages.length + 2);
    assert.equal(restored.memory, initial.memory);
    assert.ok(saved.messageId && saved.messageId === restored.messages.at(-1)?.id);
    assert.ok(restored.messages.at(-1)?.text.includes(initial.memory));
    assert.equal(balance, middle - 60);
    const page = await fetch(web + "/chat/" + item.roomId, {
      headers: { cookie },
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    });
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes(saved.messageId));
    console.log("웹 요청 → 앱 API 두 세션 → 웹 답변 ID 일치", {
      messages: [initial.messages.length, shared.messages.length, restored.messages.length],
      paid: [before, middle, balance],
      duplicate: retry.duplicate,
    });
  } finally {
    await Promise.all(clean.map((close) => close()));
  }
}
run().catch((error) => {
  console.error(
    "합성 대화 검증 실패. 로컬 서버, 합성 계정과 방의 상태를 확인하세요.",
    error instanceof Error ? error.name : "",
  );
  if (error instanceof Error)
    console.error(
      error.stack
        ?.split("\n")
        .filter((s) => s.includes("continuity.ts:"))
        .join("\n"),
    );
  process.exitCode = 1;
});

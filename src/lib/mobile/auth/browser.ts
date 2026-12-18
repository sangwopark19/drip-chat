import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { addOAuthServerContext, createAuthEndpoint } from "better-auth/api";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { generateIdTokenNonce, generateState } from "better-auth/oauth2";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import {
  account,
  identityVerifications as checks,
  mobileSessions,
  mobileTickets as tickets,
  session,
  user,
} from "@/db/schema";
import { activeIdentityProvider } from "@/lib/identity/providers";
import { getSocialProviderAvailability, SOCIAL_PROVIDERS } from "@/lib/social-auth-shared";
import { validateSocialSignup } from "@/lib/social-signup";
import { requiredConsents } from "./email";
import { digest, lockFamily, opaque, proof, type Principal, upgradeGuest } from "./session";
import { issueReauth, reauthCommand } from "./withdrawal";

export const authOrigin = "https://m.areun.ai";
const basePath = "/api/mobile/browser";
const webReturn = "https://areun.ai/api/app-return";
const browserCookie = "__Host-areun-browser";
const provider = z.enum(SOCIAL_PROVIDERS);
const endpoints = {
  kakao: "https://kauth.kakao.com",
  google: "https://accounts.google.com",
  apple: "https://appleid.apple.com",
};
const state = z.string().regex(/^[a-zA-Z0-9_-]{16,128}$/);
const challenge = { challenge: proof, state };
export const socialInput = z
  .strictObject({
    ...challenge,
    provider,
    consents: requiredConsents.optional(),
    link: z.literal(true).optional(),
    command: reauthCommand.optional(),
  })
  .refine((x) => [x.consents, x.command, x.link].filter(Boolean).length <= 1);
export const identityPurpose = z.enum(["app_age", "creator"]);
export const niceInput = z.strictObject({ ...challenge, purpose: identityPurpose });
type Social = z.output<typeof socialInput>;
type Nice = z.output<typeof niceInput>;
type Ticket = typeof tickets.$inferSelect;
const cookieOptions = "; Path=/; Secure; HttpOnly; SameSite=None";
const noStore = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
function redirect(location: string, key?: string) {
  return new Response(null, {
    status: 303,
    headers: {
      ...noStore,
      location,
      "set-cookie": browserCookie + "=" + (key ?? "") + "; Max-Age=" + (key ? 600 : 0) + cookieOptions,
    },
  });
}

function secret() {
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key || key.length < 32) throw Error("auth configuration");
  return createHmac("sha256", key).update("areun-browser/v1").digest("base64url");
}
function seal(ticket: Ticket, data: object) {
  return symmetricEncrypt({ key: secret(), data: JSON.stringify({ ...data, id: ticket.id, family: ticket.family }) });
}
async function open(ticket: Ticket) {
  const data = JSON.parse(await symmetricDecrypt({ key: secret(), data: z.string().parse(ticket.payload.sealed) }));
  if (data.id !== ticket.id || data.family !== ticket.family) throw Error("ticket");
  return data as Record<string, unknown>;
}

// 웹 가입 훅과 동일한 제공자를 사용하되 전용 키·콜백·쿠키로 분리한다. 내부 시작 API는 라우터에 노출하지 않는다.
async function mobileOAuth(reauth = false, caller?: { db: Database; p: Principal }) {
  const { auth } = await import("@/lib/auth");
  return betterAuth({
    ...auth.options,
    secret: secret(),
    baseURL: authOrigin,
    basePath,
    advanced: { cookiePrefix: "areun-browser", useSecureCookies: true },
    logger: { disabled: true },
    user: {
      ...auth.options.user,
      validateUserInfo: async (info, context) => {
        if (caller) {
          const { db, p } = caller;
          if (p.userId && p.userId !== info.user.id) return { error: "ACCOUNT_MISMATCH" };
          // 공급자 응답을 기다리는 동안 다른 기기로 바뀌었거나 탈퇴한 계정에 연결하지 않는다.
          if (!(await db.transaction((tx) => lockFamily(tx, p)))) return { error: "SESSION_EXPIRED" };
        }
        return validateSocialSignup(info, context);
      },
    },
    account: {
      accountLinking: { ...auth.options.account?.accountLinking, disableImplicitLinking: reauth },
      storeStateStrategy: "cookie",
    },
    plugins: [
      {
        id: "mobile-browser",
        endpoints: {
          startBrowserOAuth: createAuthEndpoint(
            "/start-oauth",
            {
              method: "POST",
              metadata: { scope: "server" },
              body: z.strictObject({
                provider,
                requestSignUp: z.boolean(),
                consents: requiredConsents.optional(),
                callbackURL: z.string(),
                link: z.object({ userId: z.string(), email: z.string() }).optional(),
              }),
            },
            async (ctx) => {
              const selected = ctx.context.socialProviders.find((item) => item.id === ctx.body.provider);
              if (!selected) throw Error("provider");
              if (ctx.body.consents) await addOAuthServerContext({ signupConsents: ctx.body.consents });
              const idTokenNonce = generateIdTokenNonce(selected);
              const { state, codeVerifier } = await generateState(ctx, { link: ctx.body.link, idTokenNonce });
              const redirectURI = authOrigin + basePath + "/callback/" + ctx.body.provider;
              const url = await selected.createAuthorizationURL({ state, codeVerifier, idTokenNonce, redirectURI });
              if (
                url.origin !== endpoints[ctx.body.provider] ||
                url.searchParams.get("redirect_uri") !== redirectURI ||
                url.searchParams.get("state") !== state
              )
                throw Error("provider");
              if (selected.id === "google") url.searchParams.set("prompt", "select_account");
              if (selected.id === "kakao") url.searchParams.set("prompt", "login");
              return ctx.json({ url: url.toString(), state });
            },
          ),
        },
      },
    ],
  });
}

function allowed(p: Principal, input: Social | Nice) {
  if (p.realm !== "prod" || p.channel !== "native" || process.env.MOBILE_AUTH_ENABLED !== "true") return false;
  if ("purpose" in input || input.link) return !!p.userId && p.scope === "member";
  if (input.command) return !!p.userId && p.scope === (input.command.purpose === "restore" ? "withdrawal" : "member");
  return p.scope === "guest" && !p.userId;
}

export async function startRemote(db: Database, p: Principal, input: Social | Nice) {
  if (!allowed(p, input)) return null;
  const isNice = "purpose" in input;
  if (isNice ? activeIdentityProvider()?.id !== "nice" : !getSocialProviderAvailability(process.env)[input.provider])
    return null;
  const flow = opaque(),
    key = opaque(),
    expiresAt = new Date(Date.now() + 600_000);
  return db.transaction(async (tx) => {
    if (!(await lockFamily(tx, p))) return null;
    if (isNice && p.userId) {
      const [running] = await tx
        .select({ id: checks.id })
        .from(checks)
        .where(and(eq(checks.userId, p.userId), eq(checks.provider, "nice"), eq(checks.status, "processing")));
      if (running) return null;
    }
    if (!isNice && input.command && p.userId) {
      const [bound] = await tx
        .select({ id: account.id })
        .from(account)
        .where(and(eq(account.userId, p.userId), eq(account.providerId, input.provider)));
      if (!bound) return null;
    }
    await tx
      .delete(tickets)
      .where(and(eq(tickets.family, p.familyId), inArray(tickets.purpose, ["login", "callback", "identity"])));
    const command = !isNice && input.command;
    const stored = command ? { ...input, command: { purpose: command.purpose, reason: "" } } : input;
    const commandHash = command ? digest(JSON.stringify([command.purpose, command.reason])) : undefined;
    await tx.insert(tickets).values({
      purpose: isNice ? "identity" : "login",
      userId: p.userId,
      family: p.familyId,
      challenge: input.challenge,
      digest: digest(key),
      expiresAt,
      payload: { input: stored, commandHash, flowHash: digest(flow), phase: "start" },
    });
    return { flow, expiresAt, authorizeUrl: authOrigin + basePath + "/start/" + key };
  });
}

function byPhase(db: Database, key: string, phase: string) {
  return and(
    eq(tickets.digest, digest(key)),
    gt(tickets.expiresAt, new Date()),
    isNull(tickets.consumedAt),
    sql`${tickets.payload}->>'phase' = ${phase}`,
    inArray(
      tickets.family,
      // 폐기된 세대의 브라우저 요청은 공급자 호출 전 거절한다.
      // 모바일 세션 하나에 로그인 또는 신원 확인 하나만 살아 있다.
      db
        .select({ id: mobileSessions.id })
        .from(mobileSessions)
        .where(
          and(
            eq(mobileSessions.realm, "prod"),
            isNull(mobileSessions.revokedAt),
            gt(mobileSessions.expiresAt, new Date()),
          ),
        ),
    ),
  );
}

export async function enterBrowser(db: Database, key: string) {
  if (!proof.safeParse(key).success || process.env.MOBILE_AUTH_ENABLED !== "true") return null;
  const browser = opaque();
  const [row] = await db
    .update(tickets)
    .set({ digest: digest(browser), payload: sql`${tickets.payload} || '{"phase":"opening"}'::jsonb` })
    .where(byPhase(db, key, "start"))
    .returning();
  if (!row) return null;
  let location: string;
  let data: Record<string, unknown>;
  if (row.purpose === "identity" && row.userId) {
    const nice = activeIdentityProvider();
    if (nice?.id !== "nice") return null;
    const input = niceInput.safeParse(row.payload.input).data;
    if (!input) return null;
    const requestId = randomBytes(15).toString("hex");
    await db.insert(checks).values({
      id: requestId,
      userId: row.userId,
      provider: "nice",
      purpose: input.purpose === "app_age" ? "app_age" : "app_creator",
      returnTo: "/return",
    });
    const started = await nice.start({ requestId, returnUrl: authOrigin + basePath + "/nice/" + requestId });
    if (started.form.method !== "GET" || new URL(started.form.action).protocol !== "https:") return null;
    await db.update(checks).set({ providerTxId: started.providerTxId }).where(eq(checks.id, requestId));
    location = started.form.action;
    data = { requestId, secret: started.secret };
  } else {
    const input = socialInput.safeParse(row.payload.input).data;
    if (!input) return null;
    const [owner] =
      input.link && row.userId
        ? await db.select({ userId: user.id, email: user.email }).from(user).where(eq(user.id, row.userId))
        : [];
    if (input.link && !owner) return null;
    const oauth = await mobileOAuth(!!input.command);
    const response = await oauth.api.startBrowserOAuth({
      asResponse: true,
      body: {
        provider: input.provider,
        requestSignUp: !!input.consents,
        consents: input.consents,
        link: owner,
        callbackURL: "/return/" + row.id,
      },
    });
    const { url, state } = z.object({ url: z.url(), state: z.string() }).parse(await response.json());
    const cookie = response.headers
      .getSetCookie()
      .find((c) => c.startsWith("__Secure-areun-browser.oauth_state="))
      ?.split(";")[0];
    if (!cookie) return null;
    location = url;
    data = { state, cookie };
  }
  const [opened] = await db
    .update(tickets)
    .set({ payload: { ...row.payload, phase: "return", sealed: await seal(row, data) } })
    .where(byPhase(db, browser, "opening"))
    .returning({ id: tickets.id });
  return opened ? redirect(location, browser) : null;
}

function readCookie(request: Request) {
  const values = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(browserCookie + "="));
  return values.length === 1 ? values[0].slice(browserCookie.length + 1) : "";
}
function one(params: URLSearchParams, name: string) {
  const values = params.getAll(name);
  if (values.length > 1) throw Error("ambiguity");
  return values[0] || "";
}

// 결과를 브라우저 세션으로 반영하지 않는다. 원래 설치에서 PKCE와 복귀 코드를 검증한 뒤에만 공급자를 조회한다.
export async function browserReturn(db: Database, request: Request, route: string, id: string) {
  const key = readCookie(request);
  if (!proof.safeParse(key).success || process.env.MOBILE_AUTH_ENABLED !== "true") return null;
  const [row] = await db
    .select()
    .from(tickets)
    .where(byPhase(db, key, "return"));
  if (!row) return null;
  const data = await open(row);
  const input = (row.purpose === "identity" ? niceInput : socialInput).safeParse(row.payload.input).data;
  if (!input) return null;
  const url = new URL(request.url);
  if (url.search.length > 8192) return null;
  const params = url.searchParams;
  if ("purpose" in input) {
    if (route !== "nice" || id !== data.requestId || request.method !== "GET") return null;
    data.reference = one(params, "web_transaction_id");
  } else {
    if (route !== "callback" || id !== input.provider) return null;
    if (id === "apple") {
      if (
        request.method !== "POST" ||
        url.search ||
        request.headers.get("origin") !== "https://appleid.apple.com" ||
        request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded" ||
        !Number.isInteger(Number(request.headers.get("content-length"))) ||
        Number(request.headers.get("content-length")) > 16384
      )
        return null;
      const reader = request.body?.getReader();
      if (!reader) return null;
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 16384) {
          await reader.cancel();
          return null;
        }
        chunks.push(chunk.value);
      }
      new URLSearchParams(Buffer.concat(chunks).toString("utf8")).forEach((value, name) => params.append(name, value));
    } else if (request.method !== "GET") return null;
    if (one(params, "state") !== data.state) return null;
    data.reference = one(params, "error") ? "" : one(params, "code");
    data.iss = one(params, "iss");
  }
  const code = opaque();
  const expiresAt = new Date(Math.min(row.expiresAt.getTime(), Date.now() + 60_000));
  const [issued] = await db
    .update(tickets)
    .set({
      digest: digest(code),
      expiresAt,
      payload: { ...row.payload, sealed: await seal(row, data), phase: "exchange" },
    })
    .where(byPhase(db, key, "return"))
    .returning({ id: tickets.id });
  return issued ? redirect(webReturn + "#code=" + code + "&state=" + input.state) : null;
}

type Exchange = { flow: string; code: string; verifier: string; state: string };
export async function takeRemote(db: Database, p: Principal, input: Exchange, purpose: "login" | "identity") {
  if (p.channel !== "native" || p.realm !== "prod" || process.env.MOBILE_AUTH_ENABLED !== "true") return null;
  return db.transaction(async (tx) => {
    if (!(await lockFamily(tx, p))) return null;
    const [row] = await tx
      .select()
      .from(tickets)
      .where(
        and(
          byPhase(db, input.code, "exchange"),
          eq(tickets.purpose, purpose),
          eq(tickets.family, p.familyId),
          eq(tickets.challenge, digest(input.verifier)),
        ),
      )
      .for("update");
    if (!row || row.userId !== p.userId || row.payload.flowHash !== digest(input.flow)) return null;
    const sent = (purpose === "login" ? socialInput : niceInput).safeParse(row.payload.input).data;
    if (!sent || sent.state !== input.state || !allowed(p, sent)) return null;
    const data = await open(row);
    if (purpose === "identity") {
      const [claimed] = await tx
        .update(checks)
        .set({ status: "processing" })
        .where(
          and(
            eq(checks.id, z.string().parse(data.requestId)),
            eq(checks.userId, p.userId!),
            eq(checks.status, "requested"),
          ),
        )
        .returning({ id: checks.id });
      if (!claimed) return null;
      await tx
        .update(tickets)
        .set({
          consumedAt: new Date(),
          payload: { result: "processing", flowHash: row.payload.flowHash, state: input.state },
        })
        .where(eq(tickets.id, row.id));
    } else await tx.delete(tickets).where(eq(tickets.id, row.id));
    return { row, sent, data };
  });
}

export async function exchangeRemote(db: Database, p: Principal, input: Exchange) {
  const taken = await takeRemote(db, p, input, "login");
  if (!taken || !("provider" in taken.sent) || !taken.data.reference) return null;
  const { sent, data, row } = taken;
  const oauth = await mobileOAuth(!!sent.command, { db, p });
  const callback = new URL(authOrigin + basePath + "/callback/" + sent.provider);
  callback.searchParams.set("state", z.string().parse(data.state));
  callback.searchParams.set("code", z.string().parse(data.reference));
  if (data.iss) callback.searchParams.set("iss", z.string().parse(data.iss));
  const response = await oauth.handler(new Request(callback, { headers: { cookie: z.string().parse(data.cookie) } }));
  if (response.status !== 302 || response.headers.get("location") !== "/return/" + row.id) return null;
  if (sent.link) return { linked: true };
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const identity = await oauth.api.getSession({ headers: new Headers({ cookie }), query: { disableRefresh: true } });
  if (!identity) return null;
  const [removed] = await db
    .delete(session)
    .where(and(eq(session.id, identity.session.id), eq(session.userId, identity.user.id)))
    .returning({ userId: session.userId });
  if (!removed) return null;
  if (sent.command)
    return p.userId === removed.userId ? issueReauth(db, p, sent.command, proof.parse(row.payload.commandHash)) : null;
  return db.transaction((tx) => upgradeGuest(tx, p, removed.userId));
}

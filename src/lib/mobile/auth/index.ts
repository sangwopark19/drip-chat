import "server-only";
import { eq } from "drizzle-orm";
import { account, user } from "@/db/schema";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb, runReview, inReview, type Database } from "@/db";
import { isReviewEmail } from "./review-domain";
import { reviewDb, isReviewAccount } from "@/lib/store/review";
import { mobileSessions } from "@/db/mobile-auth";
import { controls } from "../controls";
import { consentTopics } from "@/db/mobile-auth";
import { rateLimit } from "@/lib/rate-limit";
import {
  bootstrap,
  digest,
  issueGuest,
  issueView,
  mobilePrincipal,
  nonce,
  proof,
  redeemView,
  refresh,
  revokeToken,
  rotate,
  viewInput,
} from "./session";
import { minimumAge, ageChoice, consentChoice, declareAge, getAge, getConsents, setConsent } from "./consent";
import {
  completeIdentity,
  exchangeSocial,
  identityComplete,
  identityStart,
  oauthDecision,
  oauthExchange,
  oauthStart,
  simulateSocial,
  startIdentity,
  startSocial,
} from "./flows";
import { accountCommand, confirmed, reauth, reauthenticate, withdrawalSummary } from "./withdrawal";
import { emailAuth, emailCommand } from "./email";
import { exchangeRemote, niceInput, socialInput, startRemote } from "./browser";
import { getSocialProviderAvailability, isSocialProvider } from "@/lib/social-auth-shared";
import { activeIdentityProvider } from "@/lib/identity/providers";
import { mailEnabled } from "@/lib/mail";

export { mobilePrincipal, type Principal } from "./session";
export { mobileGate, hasConsent, getConsents, setConsent } from "./consent";

const privateHeaders = { "cache-control": "private, no-store" };
const routes = new Set([
  "/auth/start",
  "/auth/options",
  "/auth/simulate",
  "/auth/exchange",
  "/identity/start",
  "/bootstrap",
  "/auth/email",
  "/auth/revoke",
  "/auth/refresh",
  "/views",
  "/views/redeem",
  "/me",
  "/me/age",
  "/consents",
  "/auth/reauth",
  "/me/withdrawal",
  "/withdrawal",
  "/withdrawal/restore",
]);

function ok(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers(privateHeaders);
  if (cookie) headers.set("set-cookie", cookie);
  return Response.json({ v: 1, requestId: randomUUID(), data }, { status, headers });
}

function reject(status: number, code: string) {
  return Response.json(
    { v: 1, requestId: randomUUID(), error: { code, retryable: status === 503 } },
    { status, headers: privateHeaders },
  );
}

const invalid = () => reject(400, "invalid_input");
const expired = () => reject(401, "expired");
const restricted = () => reject(403, "restricted");
const limited = () => reject(429, "rate_limited");
const stale = () => reject(409, "stale");

export async function handleMobileAuth(
  request: Request,
  path: string,
  db: Database,
  realm: string,
): Promise<Response | null> {
  const identityFlow = /^\/identity\/([\w-]{43})\/complete$/.exec(path)?.[1];
  if (!identityFlow && !routes.has(path) && !path.startsWith("/consents/")) return null;
  const { method } = request;
  let body: unknown;
  if (method !== "GET") {
    if (
      Number(request.headers.get("content-length")) > 8192 ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return invalid();
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 8192) return invalid();
    try {
      body = JSON.parse(raw);
    } catch {
      return invalid();
    }
  }
  if (method === "POST" && path === "/bootstrap") {
    const input = bootstrap.safeParse(body);
    if (!input.success || request.headers.has("authorization")) return invalid();
    const ip = request.headers.get("x-real-ip") ?? "local";
    if (!(await rateLimit("mobile:bootstrap:" + digest(ip), 60, 60, 1, db))) return limited();
    if (realm === "prod" && String(input.data.build) !== request.headers.get("x-app-build"))
      return new Response(null, { status: 400 });
    const rules = await controls(input.data.platform);
    const guest = await issueGuest(db, realm, input.data);
    return guest
      ? ok({
          ...guest,
          serverTime: new Date(),
          minBuild: rules.minBuild,
          recommendedBuild: rules.recommendedBuild,
          ageGate: minimumAge(),
          features: ["email", "rooms"],
          hostsVersion: 1,
        })
      : expired();
  }
  if (method === "POST" && path === "/auth/revoke" && !request.headers.has("authorization")) {
    const input = z.strictObject({ revokeToken: proof }).safeParse(body);
    if (!input.success) return invalid();
    await revokeToken(db, realm, input.data.revokeToken);
    return new Response(null, { status: 204, headers: privateHeaders });
  }
  if (method === "POST" && path === "/auth/refresh") {
    const input = refresh.safeParse(body);
    if (!input.success || request.headers.has("authorization")) return invalid();
    const pair = await rotate(db, realm, input.data);
    return pair ? ok(pair) : expired();
  }
  if (method === "POST" && path === "/views/redeem") {
    const input = z.strictObject({ ticket: proof, nonce }).safeParse(body);
    if (!input.success) return invalid();
    const result = await redeemView(db, request, realm, input.data.ticket, input.data.nonce);
    return result ? ok(result.data, 200, result.cookie) : reject(410, "expired_ticket");
  }
  const principal = await mobilePrincipal(request, db, realm);
  if (!principal) return expired();
  const live = realm === "prod";
  if (method === "GET" && path === "/auth/options" && principal.channel === "native") {
    const linked = principal.userId
      ? (
          await db.select({ provider: account.providerId }).from(account).where(eq(account.userId, principal.userId))
        ).map((x) => x.provider)
      : [];
    return ok({
      linked: linked.filter(isSocialProvider),
      password: linked.includes("credential"),
      social: live && !inReview() && process.env.MOBILE_AUTH_ENABLED === "true" ? getSocialProviderAvailability(process.env) : {},
      nice: live && !inReview() && process.env.MOBILE_AUTH_ENABLED === "true" && activeIdentityProvider()?.id === "nice",
      reset: live && !inReview() && process.env.MOBILE_AUTH_ENABLED === "true" && mailEnabled() && !!process.env.MAIL_FROM,
    });
  }
  if (live && method === "POST" && (path === "/auth/start" || path === "/identity/start")) {
    const identity = path === "/identity/start";
    const input = (identity ? niceInput : socialInput).safeParse(body);
    if (!input.success) return invalid();
    const key = identity ? "identity:" : "social:";
    if (!(await rateLimit("mobile:" + key + principal.install, identity ? 5 : 20, 60, 1, db))) return limited();
    if (principal.userId && !(await rateLimit("mobile:account:" + key + principal.userId, 5, 600, 1, db)))
      return limited();
    const result = await startRemote(db, principal, input.data);
    return result ? ok(result) : restricted();
  }
  if (method === "POST" && path === "/auth/start") {
    const input = oauthStart.safeParse(body);
    if (!input.success) return invalid();
    if (!(await rateLimit("mobile:social:" + principal.install, 20, 60, 1, db))) return limited();
    const result = await startSocial(db, principal, input.data);
    return result ? ok(result) : restricted();
  }
  if (live && path === "/auth/simulate") return restricted();
  if (method === "POST" && path === "/auth/simulate") {
    const input = oauthDecision.safeParse(body);
    if (!input.success) return invalid();
    const result = await simulateSocial(db, principal, input.data);
    return result ? ok(result) : reject(410, "expired_ticket");
  }
  if (method === "POST" && path === "/auth/exchange") {
    const input = oauthExchange.safeParse(body);
    if (!input.success) return invalid();
    const result = live
      ? await exchangeRemote(db, principal, input.data)
      : await exchangeSocial(db, principal, input.data);
    return result ? ok(result) : reject(410, "expired_ticket");
  }
  if (method === "POST" && path === "/identity/start") {
    const input = identityStart.safeParse(body);
    if (!input.success) return invalid();
    if (!(await rateLimit("mobile:identity:" + principal.install, 5, 60, 1, db))) return limited();
    const result = await startIdentity(db, principal, input.data);
    return result ? ok(result) : restricted();
  }
  if (method === "POST" && identityFlow) {
    const input = identityComplete.safeParse(body);
    if (!input.success) return invalid();
    const result = await completeIdentity(db, principal, identityFlow, input.data);
    return result ? ok(result) : reject(410, "expired_ticket");
  }
  if (method === "POST" && path === "/auth/email") {
    if (live && process.env.MOBILE_AUTH_ENABLED !== "true") return restricted();
    const input = emailCommand.safeParse(body);
    if (!input.success) return invalid();
    const command = input.data;
    if (live && process.env.MOBILE_PRELAUNCH_CONFIG) {
      if (!inReview() || command.mode !== "login" || !isReviewEmail(command.email)) return restricted();
      const pair = await emailAuth(getDb(), principal, command);
      if (pair === "limited") return limited();
      return pair && typeof pair !== "string" ? ok(pair) : restricted();
    }
    if (live && isReviewEmail(command.email)) {
      if (command.mode !== "login" || principal.scope !== "guest" || principal.channel !== "native" || inReview()) return restricted();
      if (!(await rateLimit("mobile:review:" + principal.install, 10, 300, 1, db))) return limited();
      const isolated = await reviewDb();
      const session = await runReview(isolated, async () => {
        const guest = await issueGuest(isolated, realm, { platform: principal.platform, build: principal.build,
          bridgeVersions: [1], nonce: randomUUID() });
        if (!guest) return null;
        const who = (access: string) => mobilePrincipal(new Request(request.url,
          { headers: { authorization: "Bearer " + access } }), isolated, realm);
        const temporary = await who(guest.access);
        if (!temporary) return null;
        const pair = await emailAuth(isolated, temporary, command);
        if (!pair || typeof pair === "string") {
          await revokeToken(isolated, realm, guest.revokeToken);
          return null;
        }
        const member = await who(pair.access);
        if (!member?.userId || !isReviewAccount(member.userId)) {
          await revokeToken(isolated, realm, pair.revokeToken);
          return null;
        }
        return { ...pair, installProof: guest.installProof };
      });
      if (!session) return restricted();
      const retired = await db.delete(mobileSessions).where(eq(mobileSessions.id, principal.familyId)).returning({id: mobileSessions.id});
      if (!retired.length) {
        await revokeToken(isolated, realm, session.revokeToken);
        return expired();
      }
      return ok(session);
    }
    const result = await emailAuth(db, principal, command);
    if (result === "limited") return limited();
    if (result === "accepted") return ok({ accepted: true }, 202);
    return result ? ok(result) : restricted();
  }
  if (method === "POST" && path === "/views") {
    const input = viewInput.safeParse(body);
    if (!input.success) return invalid();
    const view = await issueView(db, principal, input.data);
    return view ? ok(view) : restricted();
  }
  const { userId, scope, channel } = principal;
  if (!userId) return restricted();
  if (method === "POST" && path === "/auth/reauth") {
    const input = reauth.safeParse(body);
    if (!input.success) return invalid();
    const result = await reauthenticate(db, principal, input.data);
    return result ? ok(result) : restricted();
  }
  if (
    method === "GET" &&
    ((path === "/me/withdrawal" && scope === "member") || (path === "/withdrawal" && scope === "withdrawal"))
  ) {
    const includeStars = channel === "native" && request.headers.get("x-withdrawal-info") === "2";
    const summary = await withdrawalSummary(db, userId, includeStars);
    return summary ? ok(summary) : restricted();
  }
  if (method === "POST" && ["/me/withdrawal", "/withdrawal/restore", "/auth/revoke"].includes(path)) {
    const command =
      path === "/me/withdrawal" ? "withdrawal" : path === "/withdrawal/restore" ? "restore" : "revoke_all";
    const input = (command === "revoke_all" ? confirmed.extend({ scope: z.literal("all") }) : confirmed).safeParse(
      body,
    );
    if (!input.success) return invalid();
    const result = await accountCommand(db, principal, command, input.data);
    return result ? ok(result) : restricted();
  }
  if (scope !== "member") return restricted();
  if (method === "GET" && path === "/me") {
    const age = await getAge(db, userId);
    if (!age) return restricted();
    const [owner] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
    return ok({ ...age, ...owner });
  }
  if (method === "PUT" && path === "/me/age") {
    const input = ageChoice.safeParse(body);
    if (!input.success) return invalid();
    const age = await declareAge(db, userId, input.data);
    return age ? ok(age) : stale();
  }
  if (method === "GET" && path === "/consents") return ok({ items: await getConsents(db, userId, principal.platform) });
  if (method === "PUT" && path.startsWith("/consents/")) {
    const topic = z.enum(consentTopics).safeParse(path.slice("/consents/".length));
    const input = consentChoice.safeParse(body);
    if (!topic.success || !input.success) return invalid();
    const result = await setConsent(db, userId, topic.data, input.data, channel);
    return result ? ok(result) : stale();
  }
  return reject(404, "unavailable");
}

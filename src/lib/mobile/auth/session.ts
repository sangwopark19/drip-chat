import "server-only";
import { sessionProof } from "../review-scope";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db";
import { user } from "@/db/schema";
import {
  mobileInstalls as installs,
  mobileSessions as sessions,
  mobileSecrets as secrets,
  mobileTickets as tickets,
  platforms,
} from "@/db/mobile-auth";
import type { Executor } from "@/lib/points";

export type Principal = Pick<typeof sessions.$inferSelect, "userId" | "scope" | "epoch" | "realm" | "install" | "build"> & {
  familyId: string;
  channel: "native" | "view";
  platform: (typeof platforms)[number];
};
export const opaque = () => sessionProof(randomBytes(32));
export const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
export const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const nonce = z.string().min(16).max(128);
export const bootstrap = z.strictObject({
  installProof: proof.optional(),
  platform: z.enum(platforms),
  build: z.int().min(1).max(2_147_483_647),
  bridgeVersions: z
    .array(z.int())
    .max(10)
    .refine((versions) => versions.includes(1)),
  nonce,
});
export const refresh = z.strictObject({ refresh: proof, rotationKey: z.uuid(), installProof: proof });

const ACCESS_MS = 600_000;
const FAMILY_MS = 30 * 86_400_000;
const REPLAY_MS = 30_000;

function cookieName(request: Request, realm: string) {
  const local = realm === "dev" && new URL(request.url).protocol === "http:";
  return local ? "areun-dev-view" : "__Host-areun-view";
}

function cookieTokens(request: Request, realm: string) {
  const prefix = cookieName(request, realm) + "=";
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith(prefix))
    .map((c) => c.slice(prefix.length));
}

export function sameOrigin(request: Request) {
  return request.headers.get("origin") === new URL(request.url).origin;
}

export async function mobilePrincipal(request: Request, db: Executor, realm: string): Promise<Principal | null> {
  const bearer = request.headers.get("authorization");
  const cookies = cookieTokens(request, realm);
  if ((bearer !== null ? 1 : 0) + cookies.length !== 1) return null;
  const view = bearer === null;
  const token = view ? cookies[0] : /^Bearer ([\w-]{43})$/.exec(bearer)?.[1];
  if (!proof.safeParse(token).success || !token) return null;
  if (view && request.method !== "GET" && !sameOrigin(request)) return null;
  const now = new Date();
  const [row] = await db
    .select({
      familyId: sessions.id,
      userId: sessions.userId,
      scope: sessions.scope,
      install: sessions.install,
      platform: installs.platform,
      build: sessions.build,
      epoch: sessions.epoch,
      csrf: secrets.csrfHash,
      suspended: user.suspendedUntil,
      pending: user.deletionRequestedAt,
    })
    .from(secrets)
    .innerJoin(sessions, eq(sessions.id, secrets.family))
    .innerJoin(installs, eq(installs.id, sessions.install))
    .leftJoin(user, eq(user.id, sessions.userId))
    .where(
      and(
        eq(secrets.kind, view ? "view" : "access"),
        eq(secrets.digest, digest(token)),
        gt(secrets.expiresAt, now),
        isNull(secrets.usedAt),
        eq(sessions.realm, realm),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
        isNull(installs.disabledAt),
        eq(installs.realm, realm),
        eq(installs.epoch, sessions.epoch),
      ),
    );
  if (!row || (row.suspended && row.suspended > now) || Boolean(row.pending) !== (row.scope === "withdrawal")) return null;
  if (view && request.method !== "GET" && row.csrf !== digest(request.headers.get("x-csrf") ?? "")) return null;
  const { familyId, userId, scope, install, platform, build, epoch } = row;
  return { familyId, userId, scope, install, platform, build, epoch, channel: view ? "view" : "native", realm };
}

export function revokeMobileSessions(tx: Executor, userId: string) {
  return tx.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id });
}

export function revokeToken(tx: Executor, realm: string, value: string) {
  return tx.delete(sessions).where(and(eq(sessions.realm, realm), eq(sessions.revokeHash, digest(value))));
}

export async function pruneMobileAuth(db: Executor, now = new Date()) {
  await db.delete(tickets).where(lte(tickets.expiresAt, now));
  await db.delete(secrets).where(lte(secrets.expiresAt, now));
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
}

// 설치 행을 잠근 상태에서만 호출. 이전 회원의 기기 연결·뷰 쿠키·일회권도 FK로 함께 없앤다.
async function issueFamily(
  tx: Executor,
  install: typeof installs.$inferSelect,
  build: number,
  scope: Principal["scope"],
  userId: string | null,
) {
  const epoch = install.epoch + 1;
  const access = opaque(),
    revokeToken = opaque();
  const expiresAt = new Date(Date.now() + ACCESS_MS);
  const familyExpiry = scope === "guest" ? expiresAt : new Date(Date.now() + FAMILY_MS);
  await tx.update(installs).set({ epoch }).where(eq(installs.id, install.id));
  await tx.delete(sessions).where(eq(sessions.install, install.id));
  const [row] = await tx
    .insert(sessions)
    .values({
      scope,
      userId,
      install: install.id,
      realm: install.realm,
      build,
      epoch,
      revokeHash: digest(revokeToken),
      expiresAt: familyExpiry,
    })
    .returning({ id: sessions.id });
  await tx.insert(secrets).values({ family: row.id, kind: "access", digest: digest(access), expiresAt });
  const result = { access, revokeToken, expiresAt, scope, epoch };
  if (scope === "guest") return result;
  const refresh = opaque();
  await tx.insert(secrets).values({ family: row.id, kind: "refresh", digest: digest(refresh), expiresAt: familyExpiry });
  return { ...result, refresh };
}

export async function issueGuest(db: Database, realm: string, input: z.infer<typeof bootstrap>) {
  const installProof = input.installProof ?? opaque();
  const proofHash = digest(installProof);
  return db.transaction(async (tx) => {
    const [install] = input.installProof
      ? await tx
          .select()
          .from(installs)
          .where(
            and(
              eq(installs.realm, realm),
              eq(installs.platform, input.platform),
              eq(installs.proofHash, proofHash),
              isNull(installs.disabledAt),
            ),
          )
          .for("update")
      : await tx.insert(installs).values({ realm, platform: input.platform, proofHash }).returning();
    if (!install) return null;
    return { ...(await issueFamily(tx, install, input.build, "guest", null)), installProof };
  });
}

export async function lockFamily(tx: Executor, p: Principal) {
  const [install] = await tx
    .select()
    .from(installs)
    .where(
      and(eq(installs.id, p.install), eq(installs.epoch, p.epoch), eq(installs.realm, p.realm), isNull(installs.disabledAt)),
    )
    .for("update");
  if (!install) return null;
  const [family] = await tx
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.id, p.familyId),
        eq(sessions.install, p.install),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .for("update");
  return family ? install : null;
}

export async function upgradeGuest(tx: Executor, p: Principal, userId: string) {
  if (p.scope !== "guest" || p.channel !== "native") return null;
  const [account] = await tx
    .select({ suspended: user.suspendedUntil, pending: user.deletionRequestedAt })
    .from(user)
    .where(eq(user.id, userId))
    .for("update");
  if (!account || (account.suspended && account.suspended > new Date())) return null;
  const install = await lockFamily(tx, p);
  if (!install) return null;
  return issueFamily(tx, install, p.build, account.pending ? "withdrawal" : "member", userId);
}

export async function rotate(db: Database, realm: string, input: z.infer<typeof refresh>) {
  const rotationKey = input.rotationKey.toLowerCase();
  return db.transaction(async (tx) => {
    const [install] = await tx
      .select()
      .from(installs)
      .where(and(eq(installs.proofHash, digest(input.installProof)), eq(installs.realm, realm), isNull(installs.disabledAt)))
      .for("update");
    if (!install) return null;
    const now = new Date();
    const [family] = await tx
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.install, install.id),
          eq(sessions.epoch, install.epoch),
          eq(sessions.realm, realm),
          gt(sessions.expiresAt, now),
          isNull(sessions.revokedAt),
        ),
      )
      .for("update");
    if (!family?.userId) return null;
    const [old] = await tx
      .select()
      .from(secrets)
      .where(
        and(
          eq(secrets.digest, digest(input.refresh)),
          eq(secrets.family, family.id),
          eq(secrets.kind, "refresh"),
          gt(secrets.expiresAt, now),
        ),
      );
    if (!old) return null;
    const [account] = await tx
      .select({ pending: user.deletionRequestedAt, suspended: user.suspendedUntil })
      .from(user)
      .where(eq(user.id, family.userId));
    if (
      !account ||
      (account.suspended && account.suspended > now) ||
      Boolean(account.pending) !== (family.scope === "withdrawal") ||
      (old.usedAt && (rotationKey !== old.rotationKey || now.getTime() - old.usedAt.getTime() >= REPLAY_MS))
    ) {
      await tx.delete(sessions).where(eq(sessions.id, family.id));
      return null;
    }
    // 30초 안의 동일 요청은 후속 비밀 자체를 DB에 보관하지 않고 동일한 쌍을 복구한다.
    const derive = (kind: string) =>
      sessionProof(createHmac("sha256", input.refresh)
        .update([kind, old.id, input.installProof, rotationKey].join(":"))
        .digest());
    const access = derive("access"),
      refresh = derive("refresh");
    const expiresAt = new Date(Math.min(family.expiresAt.getTime(), (old.usedAt ?? now).getTime() + ACCESS_MS));
    if (old.usedAt) {
      const [next] = await tx
        .select({ id: secrets.id })
        .from(secrets)
        .where(and(eq(secrets.family, family.id), eq(secrets.digest, digest(refresh)), isNull(secrets.usedAt)));
      if (!next) return null;
    } else {
      await tx.update(secrets).set({ usedAt: now, rotationKey }).where(eq(secrets.id, old.id));
      await tx.insert(secrets).values([
        { family: family.id, kind: "access", digest: digest(access), expiresAt },
        { family: family.id, kind: "refresh", digest: digest(refresh), expiresAt: family.expiresAt },
      ]);
    }
    return { access, refresh, expiresAt, scope: family.scope, epoch: family.epoch };
  });
}

export const viewInput = z
  .strictObject({
    screen: z.enum(["explore", "work", "room", "studio", "settings", "inbox"]),
    params: z.strictObject({ roomId: z.uuid().optional(), workId: z.uuid().optional() }).default({}),
    nonce,
  })
  .refine(
    ({ screen, params }) => (screen === "room") === Boolean(params.roomId) && (screen === "work") === Boolean(params.workId),
  );

export async function issueView(db: Database, p: Principal, input: z.infer<typeof viewInput>) {
  if (
    p.channel !== "native" ||
    p.scope === "withdrawal" ||
    (p.scope === "guest" && !["explore", "work"].includes(input.screen))
  )
    return null;
  const ticket = opaque();
  const expiresAt = new Date(Date.now() + 30_000);
  await db.insert(tickets).values({
    family: p.familyId,
    purpose: "view",
    digest: digest(ticket),
    challenge: digest(input.nonce),
    expiresAt,
    payload: { screen: input.screen, params: input.params, epoch: p.epoch },
  });
  return { ticket, expiresAt };
}

export async function redeemView(db: Database, request: Request, realm: string, ticket: string, nonce: string) {
  if (!sameOrigin(request) || request.headers.has("authorization")) return null;
  return db.transaction(async (tx) => {
    const now = new Date();
    const [grant] = await tx
      .update(tickets)
      .set({ consumedAt: now })
      .where(
        and(
          eq(tickets.digest, digest(ticket)),
          eq(tickets.purpose, "view"),
          isNull(tickets.consumedAt),
          gt(tickets.expiresAt, now),
          eq(tickets.challenge, digest(nonce)),
        ),
      )
      .returning();
    if (!grant) return null;
    // 변경 전에 발급한 일회권도 현재 허용한 화면과 인자만 열 수 있다.
    const view = viewInput.safeParse({ screen: grant.payload.screen, params: grant.payload.params, nonce });
    if (!view.success) return null;
    const [family] = await tx
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.id, grant.family),
          eq(sessions.realm, realm),
          gt(sessions.expiresAt, now),
          isNull(sessions.revokedAt),
        ),
      );
    if (!family || family.epoch !== grant.payload.epoch) return null;
    const token = opaque(),
      csrf = opaque();
    const expiresAt = new Date(Math.min(family.expiresAt.getTime(), now.getTime() + ACCESS_MS));
    await tx.delete(secrets).where(and(eq(secrets.family, family.id), eq(secrets.kind, "view")));
    await tx.insert(secrets).values({
      family: family.id,
      kind: "view",
      digest: digest(token),
      csrfHash: digest(csrf),
      expiresAt,
    });
    const name = cookieName(request, realm);
    const cookie =
      `${name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=600` + (name.startsWith("__Host-") ? "; Secure" : "");
    return { cookie, data: { screen: view.data.screen, params: view.data.params, epoch: family.epoch, csrf, expiresAt } };
  });
}

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { pointLots, session, user } from "@/db/schema";
import { registerBetaCreatorEmails } from "./beta-creator-crowns";

const origin = "https://areun.example.test";
const email = "creator@example.test";
const password = "local-test-password-only";
const callbackURL = "/verify-email?next=%2Fstore";
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.BETTER_AUTH_URL = origin;
process.env.BETTER_AUTH_SECRET = "test-only-email-verification-secret-at-least-32-chars";
process.env.RESEND_API_KEY = "local-fake-mail-transport";
const originalFetch = globalThis.fetch;
const links: string[] = [];
let auth: (typeof import("./auth"))["auth"];

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.resend.com/emails");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.to, [email]);
    const href = body.html.match(/href="([^"]+)"/)?.[1];
    assert.ok(href);
    links.push(href.replaceAll("&amp;", "&"));
    return Response.json({ id: "test-delivery" });
  };
  ({ auth } = await import("./auth"));
});
after(async () => {
  globalThis.fetch = originalFetch;
  await closeDb();
});

const post = (path: string, body: object) => auth.handler(new Request(origin + "/api/auth" + path, {
  method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body),
}));

test("가입·로그인에서 인증을 요청하고 링크를 확인하면 세션과 제작자 지원금을 한 번만 준다", async () => {
  await registerBetaCreatorEmails([email]);
  const signup = await post("/sign-up/email", { name: "제작자", email, password, callbackURL });
  assert.equal(signup.status, 200);
  assert.equal((await signup.json()).token, null);
  assert.equal(links.length, 1);
  const signin = await post("/sign-in/email", { email, password, callbackURL });
  assert.equal(signin.status, 403);
  assert.equal((await signin.json()).code, "EMAIL_NOT_VERIFIED");
  assert.equal(links.length, 2);
  assert.equal((await post("/send-verification-email", { email, callbackURL })).status, 200);
  assert.equal(links.length, 3);
  const [member] = await db.select().from(user).where(eq(user.email, email));
  assert.equal(member.points, 0);
  assert.equal((await db.select().from(session)).length, 0);
  const tokenLink = links.at(-1)!;
  assert.equal(new URL(tokenLink).searchParams.get("callbackURL"), callbackURL);
  const verified = await auth.handler(new Request(tokenLink));
  assert.equal(verified.status, 302);
  assert.equal(new URL(verified.headers.get("location")!, origin).pathname, "/verify-email");
  assert.ok(verified.headers.get("set-cookie"));
  await auth.handler(new Request(tokenLink));
  assert.equal((await post("/sign-in/email", { email, password })).status, 200);
  const [checked] = await db.select().from(user).where(eq(user.id, member.id));
  assert.ok(checked.emailVerified);
  assert.equal(checked.points, 31_000);
  const lots = await db.select().from(pointLots).where(eq(pointLots.userId, member.id));
  assert.equal(lots.filter((lot) => lot.kind === "dev" && lot.amount === 30_000 && lot.expiresAt === null).length, 1);
});

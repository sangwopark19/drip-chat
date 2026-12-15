import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { couponRedemptions, coupons, orders, pointTransactions, user } from "@/db/schema";
import { couponHref, couponVerification } from "./coupon-link";

// 실제 가입·인증 헤더와 메일 본문을 쓰되 외부 발송은 가로채고 DB는 메모리에만 둔다.
const origin = "https://coupon.example.test";
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.BETTER_AUTH_SECRET = "unit-test-coupon-verification-only-1234567890";
process.env.BETTER_AUTH_URL = origin;
process.env.RESEND_API_KEY = "fake-key";
const realFetch = globalThis.fetch;
let auth: (typeof import("@/lib/auth"))["auth"];
let mailLink = "";

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.resend.com/emails");
    const { html } = JSON.parse(String(init?.body));
    mailLink = html.match(/<a href="([^"]+)"/)[1].replaceAll("&amp;", "&");
    return Response.json({ id: "fixture" });
  };
  auth = (await import("@/lib/auth")).auth;
});

after(async () => {
  globalThis.fetch = realFetch;
  await closeDb();
});

function post(path: string, body: Record<string, unknown>, cookie = "") {
  return auth.handler(new Request(`${origin}/api/auth/${path}`, {
    method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body),
  }));
}

function cookies(response: Response) {
  return response.headers.getSetCookie().map((v) => v.split(";")[0]).join("; ");
}

test("이메일 가입 즉시 1,000 지급 → 요청한 메일만 발송 → 다른 브라우저·오류·중복 클릭에도 수동 등록 경로 유지", async () => {
  await db.insert(coupons).values({ code: "AREUNXMAS", title: "테스트 선물", kind: "charge_double", reward: 0, maxBonus: 50_000 });
  const email = "reader@example.test";
  const signup = await post("sign-up/email", { name: "첫 독자", email, password: "test-only-reader-1234" });
  assert.equal(signup.status, 200);
  const [reader] = await db.select().from(user).where(eq(user.email, email));
  assert.deepEqual([reader.emailVerified, reader.points, mailLink], [false, 1000, ""]);
  const callbackURL = couponHref("AREUNXMAS", "done");
  assert.equal((await post("send-verification-email", { email, callbackURL }, cookies(signup))).status, 200);
  const link = new URL(mailLink);
  assert.equal(link.origin, origin);
  assert.equal(link.searchParams.get("callbackURL"), callbackURL);

  const invalid = new URL(link);
  invalid.searchParams.set("token", "invalid");
  const failed = await auth.handler(new Request(invalid));
  const params = new URL(failed.headers.get("location")!, origin).searchParams;
  assert.equal(params.get("coupon"), "AREUNXMAS");
  assert.equal(couponVerification(params.get("verify")!, params.get("error")!), "INVALID_TOKEN");
  assert.equal((await db.select().from(user).where(eq(user.id, reader.id)))[0].emailVerified, false);

  const success = await auth.handler(new Request(link));
  assert.equal(success.status, 302);
  assert.equal(success.headers.get("location"), callbackURL);
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(success) }) });
  assert.equal(session?.user.id, reader.id);
  assert.equal(session?.user.emailVerified, true);
  const duplicate = await auth.handler(new Request(link));
  assert.equal(duplicate.headers.get("location"), callbackURL);
  assert.equal(cookies(duplicate).includes("session_token"), false);
  assert.equal((await db.select().from(pointTransactions).where(eq(pointTransactions.type, "signup"))).length, 1);
  assert.equal((await db.select().from(couponRedemptions)).length, 0);
  assert.equal((await db.select().from(orders)).length, 0);
});

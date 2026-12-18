import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { chatRooms, user } from "@/db/schema";
import { checkCredential } from "@/lib/mobile/auth/email";
import { local, operator, prepareLocal, seedOnce, webFixture } from "../../../scripts/mobile/local";
import { handleStart } from "./start";

for (const key of Object.keys(process.env)) {
  if (
    /^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_)/.test(
      key,
    )
  )
    delete process.env[key];
}
Object.assign(process.env, {
  PGLITE_DIR: "memory://",
  MOBILE_CONFIG: JSON.stringify(local),
  BETTER_AUTH_SECRET: randomUUID(),
});
after(() => closeDb());

test("기존 합성 독자의 장면을 재선택해도 같은 방을 열고 운영자만 한 번 추가한다", async () => {
  await prepareLocal();
  await prepareLocal();
  const { userId, workId, roomId } = await webFixture();
  await seedOnce();
  await seedOnce();
  const [admin] = await db.select().from(user).where(eq(user.email, operator.email));
  assert.equal(admin.role, "admin");
  assert.notEqual(admin.id, userId);
  assert.equal((await checkCredential(db, { email: operator.email }, operator.password))?.id, admin.id);
  const install = randomUUID();
  const post = async (path: string, data: unknown) => {
    const req = new Request("https://local.invalid" + path, { method: "POST", body: JSON.stringify(data) });
    const res = await handleStart(req, path, db, { userId, install });
    assert.equal(res?.status, 200);
    return (await res.json()).data;
  };
  const { intent } = await post("/intents", { workId, version: 1, sceneKey: "book" });
  assert.equal((await post("/rooms", { intent, mode: "resume" })).roomId, roomId);
  assert.equal((await db.select().from(chatRooms)).length, 1);
});

test("영역 표식이 다르거나 없는 기존 DB에는 모바일 이행 기록도 남기지 않는다", async () => {
  await closeDb();
  await db.execute(sql`create table unrelated(id int)`);
  await assert.rejects(prepareLocal, { message: "dbId" });
  await db.execute(sql`create table mobile_environment(singleton boolean, realm text, environment_id uuid)`);
  await db.execute(sql`insert into mobile_environment values (true, 'beta', 'ea091c77-4b33-4ae6-81a8-9acbdeb7aec2')`);
  await assert.rejects(prepareLocal, { message: "dbId" });
  const result = await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') as journal,
    to_regclass('public.user') as users, realm from mobile_environment`);
  assert.partialDeepStrictEqual(result, { rows: [{ journal: null, users: null, realm: "beta" }] });
});

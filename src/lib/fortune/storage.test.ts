import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { fortuneDailyTotals, sajuProfiles, user } from "@/db/schema";
import { birthMoment } from "./input";
import { readPass, signPass } from "./pass";
import { deleteSajuProfile, getSajuProfile, saveSajuProfile } from "./profile";
import { countDaily, returnTurn, takeTurn, takeView, turnsUsed, viewsLeft } from "./usage";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.BETTER_AUTH_SECRET = "fortune-test-secret";

const TODAY = "2027-01-05";
const INPUT = { calendar: "solar", y: 1996, m: 5, d: 15, leap: false, time: "09:30", gender: "female" } as const;

before(async () => {
  await migrate(getDb() as unknown as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(closeDb);

async function newUser(values: Partial<typeof user.$inferInsert> = {}) {
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: "시험", email: `${id}@example.com`, emailVerified: true, ...values });
  return id;
}
const birthOf = (input: Parameters<typeof birthMoment>[0]) => {
  const birth = birthMoment(input, TODAY);
  assert.ok(typeof birth !== "string", String(birth));
  return birth;
};
const save = (id: string, input: Parameters<typeof saveSajuProfile>[1] = INPUT, replace = false) => saveSajuProfile(id, input, birthOf(input), TODAY, replace);

test("없는 날짜와 앞날은 까닭을 알려 거른다", () => {
  const date = { y: 2026, m: 2, d: 30, time: null };
  assert.equal(birthMoment(date, TODAY), "없는 날짜예요.");
  assert.equal(birthMoment({ ...date, y: 2027, m: 1, d: 6 }, TODAY), "생년월일을 다시 확인해 주세요.");
  assert.equal(birthMoment({ ...date, y: 1996, d: 1, calendar: "lunar", leap: true }, TODAY), "1996년에는 윤2월이 없어요.");
});

test("비회원은 운세마다 하루 한 번, 회원은 다섯 번 본다", async () => {
  const guest = { owner: "guest", member: false }, member = { owner: "member", member: true };
  assert.equal(await takeView("saju", guest, TODAY), true);
  assert.equal(await takeView("saju", guest, TODAY), false);
  assert.equal(await takeView("star", guest, TODAY), true);
  assert.equal(await takeView("saju", guest, "2027-01-06"), true);
  for (let i = 0; i < 5; i++) assert.equal(await takeView("saju", member, TODAY), true);
  assert.equal(await takeView("saju", member, TODAY), false);
  assert.deepEqual(await viewsLeft(guest, TODAY), { saju: 0, star: 0, tarot: 1 });
});

test("질문은 비회원 3번, 가입하면 같은 결과로 15번까지이고 답을 못 받으면 돌려준다", async () => {
  for (const n of [1, 2, 3]) assert.equal(await takeTurn("r1", false), n);
  assert.equal(await takeTurn("r1", false), null);
  assert.equal(await turnsUsed("r1"), 3);
  assert.equal(await takeTurn("r1", true), 4);
  await returnTurn("r1");
  assert.equal(await turnsUsed("r1"), 3);
});

test("동시에 물어도 한도를 넘지 않는다", async () => {
  const taken = await Promise.all(Array.from({ length: 8 }, () => takeTurn("r2", false)));
  assert.equal(taken.filter((n) => n !== null).length, 3);
});

test("서명한 결과는 고치면 읽히지 않고 지난 대화는 여섯 번까지만 담는다", async () => {
  const facts = { kind: "tarot", tarot: { topic: "마음", cards: [1, 2, 3] } } as const;
  const turns = Array.from({ length: 9 }, (_, i) => ({ q: `q${i}`, a: `a${i}` }));
  const pass = await signPass({ id: "r3", facts: { kind: "tarot", tarot: { ...facts.tarot, cards: [...facts.tarot.cards] } }, turns });
  const read = await readPass(pass);
  assert.deepEqual(read?.facts, facts);
  assert.deepEqual(read?.turns.map((t) => t.q), ["q3", "q4", "q5", "q6", "q7", "q8"]);
  const [head, body, sign] = pass.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), turns: [] })).toString("base64url");
  assert.equal(await readPass([head, forged, sign].join(".")), null);
});

test("저장하면 기본 프로필에 생년월일과 성별이 들어가고 한 명에 하나만 남는다", async () => {
  const id = await newUser();
  assert.equal(await save(id), "saved");
  assert.equal(await save(id, { ...INPUT, time: null }), "saved");
  const [me] = await db.select().from(user).where(eq(user.id, id));
  assert.deepEqual([me.birthDate, me.gender], ["1996-05-15", "female"]);
  const rows = await db.select().from(sajuProfiles).where(eq(sajuProfiles.userId, id));
  assert.deepEqual(rows.map((r) => [r.birthTime, r.result.pillars.hour]), [[null, null]]);
});

test("기본 프로필과 다르면 묻기 전에는 바꾸지 않는다", async () => {
  const id = await newUser({ birthDate: "1990-01-01", gender: "male" });
  assert.equal(await save(id), "mismatch");
  assert.equal(await getSajuProfile(id), null);
  assert.equal(await save(id, INPUT, true), "saved");
  assert.equal((await db.select().from(user).where(eq(user.id, id)))[0].birthDate, "1996-05-15");
});

test("음력은 양력으로 바꿔 저장하고, 성별을 고르지 않으면 있던 성별을 둔다", async () => {
  const id = await newUser({ gender: "male" });
  const input = { ...INPUT, calendar: "lunar", y: 1996, m: 3, d: 28, gender: "" } as const;
  assert.equal(await save(id, input), "saved");
  const [me] = await db.select().from(user).where(eq(user.id, id));
  assert.deepEqual([me.birthDate, me.gender], ["1996-05-15", "male"]);
});

test("만 14세가 안 되면 저장하지 않는다", async () => {
  const id = await newUser();
  assert.equal(await save(id, { ...INPUT, y: 2013, m: 1, d: 6 }), "young");
  assert.equal(await save(id, { ...INPUT, y: 2013, m: 1, d: 5 }), "saved");
});

test("저장한 뒤 생년월일을 고치면 알리고, 지우거나 탈퇴하면 사라진다", async () => {
  const id = await newUser();
  await save(id);
  assert.equal((await getSajuProfile(id))!.outdated, false);
  await db.update(user).set({ birthDate: "1996-05-16" }).where(eq(user.id, id));
  assert.equal((await getSajuProfile(id))!.outdated, true);
  await deleteSajuProfile(id);
  assert.equal(await getSajuProfile(id), null);
  assert.equal((await db.select().from(user).where(eq(user.id, id)))[0].birthDate, "1996-05-16");
  await save(id, INPUT, true);
  await db.delete(user).where(eq(user.id, id));
  assert.equal((await db.select().from(sajuProfiles).where(eq(sajuProfiles.userId, id))).length, 0);
});

test("일별 합계는 날, 운세, 회원 여부로만 쌓인다", async () => {
  await Promise.all([countDaily(TODAY, "star", false, "views"), countDaily(TODAY, "star", false, "views"), countDaily(TODAY, "star", false, "turns")]);
  assert.deepEqual(await db.select().from(fortuneDailyTotals), [{ day: TODAY, kind: "star", member: false, views: 2, turns: 1, saves: 0 }]);
});

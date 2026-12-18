import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db, getDb } from "@/db";
import { aiModels, categories, account, characters, chatRooms, messages, mobileEnvironment, user } from "@/db/schema";
import { approveMemory, approveMessage, classifyRoom, reviewWork, submitWork } from "@/lib/access";
import { grantPoints } from "@/lib/points";
import { localServerConfig, openMobile } from "@/lib/mobile/environment";

export const local = {
  realm: "dev",
  host: "127.0.0.1:3817",
  dbId: "99275a6b-399b-461b-832c-7d62db119161",
  bucket: "mobile-local",
  appId: "ai.areun.mobile.dev",
  authIssuer: "local-v1",
  paymentMode: "mock",
  pushProject: "mock",
  emailMode: "sink",
  aiPool: "mock",
};

export async function prepareLocal() {
  localServerConfig(process.env, local.host);
  // 이미 데이터가 있는 폴더는 이행 기록을 쓰기 전에 소유 영역부터 확인한다.
  const probe = await db.execute(sql`
    select to_regclass('public.mobile_environment') is not null as marked,
           exists (select 1 from pg_tables where schemaname in ('public', 'drizzle')) as populated
  `);
  const state = z.object({ rows: z.tuple([z.object({ marked: z.boolean(), populated: z.boolean() })]) }).parse(probe).rows[0];
  const checkMarker = () => openMobile(local, async () => (await db.select().from(mobileEnvironment))[0]);
  if (state.marked) await checkMarker();
  else if (state.populated) throw Error("dbId");
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  if (!state.marked) await db.insert(mobileEnvironment).values({ realm: local.realm, dbId: local.dbId });
  await checkMarker();
}

export const reader = { email: "reader@example.invalid", password: "OnlyLocal-3817" };
export async function webFixture() {
  localServerConfig(process.env, local.host);
  await openMobile(local, async () => (await db.select().from(mobileEnvironment))[0]);
  await db.insert(categories).values({ id: "slice", name: "일상" }).onConflictDoNothing();
  await db
    .insert(aiModels)
    .values({ id: "gemini-3-8-flash", name: "모의 모델", cost: 60, isDefault: true })
    .onConflictDoNothing();
  const userId = randomUUID(),
    maker = randomUUID();
  const memory = "우리는 토요일마다 파란 책갈피를 교환해.";
  await db.insert(user).values([
    { id: userId, name: "PROFILE_PRIVATE", creatorVerifiedAt: new Date(), email: reader.email, emailVerified: true },
    { id: maker, name: "책방지기", email: maker + "@example.invalid" },
  ]);
  await db.insert(account).values({
    id: randomUUID(),
    userId,
    providerId: "credential",
    accountId: userId,
    password: await hashPassword(reader.password),
  });
  await db.insert(account).values(
    ["google", "kakao", "apple", "identity"].map((provider) => ({
      id: randomUUID(),
      userId,
      providerId: "mock:" + provider,
      accountId: "local-reader",
    })),
  );
  await grantPoints(userId, 1000, "charge");
  const [work] = await db
    .insert(characters)
    .values({
      creatorId: maker,
      name: "토요일의 책방",
      reviewStatus: "approved",
      description: "소나기가 쏟아진 오후, 매주 같은 자리에 앉는 단골과 눈이 마주쳤다.",
      scenarios: [
        {
          id: "book",
          title: "빗소리가 들리는 창가",
          situation: "",
          date: "",
          location: "",
          firstMessage: "오늘도 그 자리, 비워 뒀어요.",
          playGuide: "",
          replySuggestions: [],
        },
      ],
      status: "published",
      visibility: "public",
      publishedAt: new Date(),
    })
    .returning();
  const version = await submitWork(db, maker, work.id);
  if (!version || !(await reviewWork(db, version.id, "approved"))) throw Error("review");
  const [room] = await db
    .insert(chatRooms)
    .values({ userId, characterId: work.id, memoryBook: memory, messageCount: 2 })
    .returning();
  const first = randomUUID(),
    anchor = randomUUID();
  const lines = await db
    .insert(messages)
    .values([
      {
        id: first,
        roomId: room.id,
        role: "user",
        content: "토요일마다 여기서 만날까?",
        createdAt: new Date(Date.now() - 2000),
      },
      {
        id: anchor,
        roomId: room.id,
        role: "assistant",
        content: "그럼 책갈피를 서로 바꿔 읽자.",
        createdAt: new Date(Date.now() - 1000),
      },
    ])
    .returning();
  await classifyRoom(db, room.id, false, "book");
  for (const line of lines) await approveMessage(db, room.id, line.id, line.content);
  if (!(await approveMemory(db, room.id, memory))) throw Error("memory");
  return { userId, roomId: room.id, workId: work.id, anchor, memory };
}

// 로컬 모의 계정이다. 환경·DB 표식이 맞지 않으면 계정 조회나 생성을 진행하지 않는다.
export const operator = { email: "operator@example.invalid", password: "LocalReview-3817" };
export async function seedOnce() {
  localServerConfig(process.env, local.host);
  await openMobile(local, async () => (await db.select().from(mobileEnvironment))[0]);
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, reader.email));
  if (!existing) await webFixture();
  await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(user)
      .values({
        id: randomUUID(),
        email: operator.email,
        name: "시험 운영자",
        emailVerified: true,
        role: "admin",
      })
      .onConflictDoNothing()
      .returning({ id: user.id });
    if (!inserted) return;
    await tx.insert(account).values({
      id: randomUUID(),
      userId: inserted.id,
      providerId: "credential",
      accountId: inserted.id,
      password: await hashPassword(operator.password),
    });
  });
}

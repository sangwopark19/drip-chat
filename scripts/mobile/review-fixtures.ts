import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { PASSWORD_MAX } from "@/components/me/limits";
import type { Database } from "@/db";
import {
  account,
  aiModels,
  categories,
  characterDrafts,
  characters,
  chatRooms,
  imageModels,
  messages,
  mobileEnvironment,
  mobileInstalls,
  orders,
  pointLots,
  user,
} from "@/db/schema";
import { approveMemory, approveMessage, classifyRoom } from "@/lib/access/rooms";
import { reviewWork, submitWork } from "@/lib/access/works";
import { saveVerifiedAge } from "@/lib/mobile/auth/consent";
import { isReviewEmail } from "@/lib/mobile/auth/review-domain";
import { grantPoints } from "@/lib/points";
import { assertReviewMarker, isReviewAccount, reviewConnection } from "@/lib/store/review";

const credentials = z
  .array(
    z.strictObject({
      email: z.email().max(254).refine(isReviewEmail),
      password: z
        .string()
        .min(16)
        .max(PASSWORD_MAX)
        .refine((value) => value === value.trim()),
    }),
  )
  .length(3);
const modelId = z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/);
const model = z.strictObject({ id: modelId, cost: z.int().positive().max(100000) });

export function reviewSeedPlan(env: Record<string, string | undefined>) {
  if (
    env.NODE_ENV === "production" ||
    env.CI ||
    env.VERCEL ||
    env.DATABASE_URL ||
    env.PGLITE_DIR ||
    env.MOBILE_CONFIG ||
    env.MOBILE_PRELAUNCH_CONFIG ||
    env.SUPABASE_URL ||
    env.PGHOST ||
    env.PGSERVICE ||
    env.PGSSLMODE ||
    env.PGOPTIONS ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === "0"
  )
    throw Error("environment");
  const connection = reviewConnection(
    env.MOBILE_REVIEW_DATABASE_URL ?? "",
    "postgresql://postgres.utgemtckjvoozibmttai@localhost/postgres",
  );
  const ids = z
    .array(z.uuid())
    .length(3)
    .parse(JSON.parse(env.MOBILE_REVIEW_USER_IDS ?? "null"));
  const login = credentials.parse(JSON.parse(env.MOBILE_REVIEW_CREDENTIALS ?? "null"));
  if (
    [ids, login.map((x) => x.email.toLowerCase()), login.map((x) => x.password)].some(
      (values) => new Set(values).size !== 3,
    )
  )
    throw Error("duplicate");
  const users = login.map((row, i) => ({ ...row, email: row.email.toLowerCase(), id: ids[i] }));
  // DB 시드에는 승인된 판매 단가와 비밀이 아닌 모델 ID만 필요하다. 운영 키나 원장을 읽지 않는다.
  const policy = z.object({ chat: modelId, scene: modelId }).parse(JSON.parse(env.MOBILE_AI_POLICY ?? "null"));
  const chat = model.parse(JSON.parse(env.MOBILE_REVIEW_MODEL ?? "null"));
  const scene = model
    .extend({ sizing: z.enum(["aspect", "pixel"]) })
    .parse(JSON.parse(env.MOBILE_REVIEW_IMAGE_MODEL ?? "null"));
  if (chat.id !== policy.chat || scene.id !== policy.scene || chat.id === scene.id) throw Error("model");
  return { connection, users, model: chat, scene };
}

// 이 함수는 접근할 DB를 인수로만 받는다. 프로젝트 생성·스키마 이행·DB 표식 등록·운영 데이터 조회를 하지 않는다.
export async function seedReviewFixtures(target: Database, plan: ReturnType<typeof reviewSeedPlan>) {
  if (plan.users.some((u) => !isReviewAccount(u.id)) || plan.users.length !== 3) throw Error("account");
  return target.transaction(async (tx) => {
    const [marker] = await tx.select().from(mobileEnvironment).for("update");
    assertReviewMarker(marker);
    for (const table of [
      user,
      account,
      characters,
      orders,
      pointLots,
      mobileInstalls,
      aiModels,
      imageModels,
      categories,
    ]) {
      if (
        (
          await tx
            .select({ exists: sql`1` })
            .from(table)
            .limit(1)
        ).length
      )
        throw Error("populated");
    }
    const now = new Date();
    const [reader, creator] = plan.users;
    await tx.insert(categories).values({ id: "slice", name: "일상" });
    await tx.insert(aiModels).values({ ...plan.model, name: "대화", isDefault: true });
    await tx.insert(imageModels).values({
      ...plan.scene,
      name: "장면",
      enabled: true,
      isDefault: true,
      allowsAdult: false,
      aspectRatios: ["1:1"],
    });
    for (const [index, person] of plan.users.entries()) {
      const maker = index === 1;
      await tx.insert(user).values({
        id: person.id,
        email: person.email,
        emailVerified: true,
        name: ["독자", "책방지기", "탈퇴 확인"][index],
        role: "user",
        creatorGrade: maker ? "sprout" : "none",
        creatorVerifiedAt: maker ? now : null,
      });
      await tx.insert(account).values({
        id: randomUUID(),
        userId: person.id,
        providerId: "credential",
        accountId: person.id,
        password: await hashPassword(person.password),
      });
      await saveVerifiedAge(tx, person.id, 25);
      await grantPoints(
        person.id,
        3000,
        "admin",
        "심사 계정 이용분",
        { kind: index === 0 ? "dev" : "bonus", expiresInDays: null },
        tx,
      );
    }
    const story = {
      name: "비 오는 토요일",
      description: "소나기를 피해 들어간 동네 책방에서 책갈피를 교환하기로 한 두 친구.",
      systemPrompt: "성인 책방지기와 오랜 친구가 좋아하는 책과 일상을 이야기한다.",
      title: "창가의 단골 자리",
      firstMessage: "오늘도 그 자리, 비워 뒀어요.",
    };
    const next = {
      name: "마지막 수요일",
      description: "매월 마지막 수요일에만 열리는 낭독회에 초대받았다.",
      systemPrompt: "성인 낭독회 진행자로서 초대 손님과 책의 한 구절을 나눈다.",
      title: "저녁 낭독회",
      firstMessage: "오늘 읽고 싶은 책을 한 권 골라 볼까요?",
    };
    let visibleId = "";
    for (const source of [story, next]) {
      const visible = source === story;
      const { title, firstMessage, ...fields } = source;
      const [work] = await tx
        .insert(characters)
        .values({
          ...fields,
          creatorId: creator.id,
          status: "published",
          visibility: "public",
          publishedAt: now,
          updatedAt: now,
          categoryId: "slice",
          recommendedModel: plan.model.id,
          reviewStatus: visible ? "approved" : "pending",
          scenarios: [
            {
              id: "opening",
              title,
              firstMessage,
              situation: "",
              date: "",
              location: "",
              playGuide: "",
              replySuggestions: [],
            },
          ],
        })
        .returning({ id: characters.id });
      const version = await submitWork(tx, creator.id, work.id);
      if (visible) {
        if (!(await reviewWork(tx, version.id, "approved", "심사용 합성 일반 작품"))) throw Error("review");
        visibleId = work.id;
      } else {
        const data = { ...source, categoryId: "slice", recommendedModel: plan.model.id, tags: ["책방"], situation: "" };
        await tx.insert(characterDrafts).values({
          userId: creator.id,
          characterId: work.id,
          name: source.name,
          data: { _mobile: { data, rev: 1, versionAt: now.toISOString() } },
        });
      }
    }
    const memory = "토요일마다 우리는 책방에서 파란 책갈피를 교환한다.";
    const [room] = await tx
      .insert(chatRooms)
      .values({
        userId: reader.id,
        characterId: visibleId,
        memoryBook: memory,
        messageCount: 2,
      })
      .returning({ id: chatRooms.id });
    if (!(await classifyRoom(tx, room.id, false, "opening"))) throw Error("room");
    const lines = await tx
      .insert(messages)
      .values([
        {
          id: randomUUID(),
          roomId: room.id,
          role: "user",
          content: "토요일마다 여기서 만날까요?",
          createdAt: new Date(+now - 2_000),
        },
        {
          id: randomUUID(),
          roomId: room.id,
          role: "assistant",
          content: "좋아요. 파란 책갈피도 서로 바꿔 읽어요.",
          createdAt: new Date(+now - 1_000),
        },
      ])
      .returning();
    for (const line of lines) if (!(await approveMessage(tx, room.id, line.id, line.content))) throw Error("message");
    if (!(await approveMemory(tx, room.id, memory))) throw Error("memory");
    return { accounts: 3, approved: 1, pending: 1, rooms: 1, messages: 2 };
  });
}

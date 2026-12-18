import "./env";
import { hashPassword } from "better-auth/crypto";
import { and, count, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { closeDb, getDb } from "../src/db";
import {
  account,
  aiModels,
  banners,
  categories,
  characters,
  characterTags,
  coupons,
  homeSections,
  imageModels,
  notices,
  tags,
  user,
  type CharacterImage,
} from "../src/db/schema";
import { SIGNUP_BONUS } from "../src/lib/config";
import { isRetiredBanner } from "../src/lib/banner-text";
import { grantPoints } from "../src/lib/points";
import { bannerImagePath, characterImageList, creatorAvatarPath } from "./art/manifest";
import {
  BANNERS,
  CATEGORIES,
  CATEGORY_RENAMES,
  CHARACTERS,
  COUPONS,
  CREATORS,
  HOME_SECTIONS,
  IMAGE_MODELS,
  MODELS,
  NOTICES,
  PRIMARY_TAGS,
} from "./seed-data";

const db = getDb();

/** Better Auth 방식(credential 계정 + 해시 비밀번호)으로 사용자를 만든다. */
async function ensureUser(opts: { email: string; name: string; password: string; role?: string; bio?: string; image?: string }) {
  const [existing] = await db.select().from(user).where(eq(user.email, opts.email));
  if (existing) return existing.id;
  const id = nanoid(32);
  await db.insert(user).values({
    id,
    email: opts.email,
    name: opts.name,
    emailVerified: true,
    role: opts.role ?? "user",
    bio: opts.bio ?? "",
    image: opts.image ?? null,
  });
  await db.insert(account).values({
    id: nanoid(32),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await hashPassword(opts.password),
  });
  await grantPoints(id, SIGNUP_BONUS, "signup", "가입 축하 크라운", { expiresInDays: null });
  return id;
}

async function main() {
  // 1) 카테고리 (관리자 화면에서 바꾸지 않으므로 이름·순서는 시드를 따른다)
  await db
    .insert(categories)
    .values(CATEGORIES.map((c, i) => ({ ...c, sortOrder: i })))
    .onConflictDoUpdate({ target: categories.id, set: { name: sql`excluded.name`, sortOrder: sql`excluded.sort_order` } });
  // 이전 시드의 카테고리(2026-10-30 전 14종)는 새 카테고리로 옮기고 지운다 (운영 DB는 scripts/ops/2026-10-30-tookit-categories.sql).
  const categoryIds = CATEGORIES.map((c) => c.id);
  for (const [from, to] of Object.entries(CATEGORY_RENAMES)) {
    if (from === to) continue;
    await db.update(characters).set({ categoryId: to }).where(eq(characters.categoryId, from));
    await db
      .update(homeSections)
      .set({ param: to })
      .where(and(eq(homeSections.kind, "category"), eq(homeSections.param, from)));
  }
  await db.delete(categories).where(notInArray(categories.id, categoryIds));

  // 2) 모델 카탈로그 (운영 중 관리자가 바꾼 값은 덮어쓰지 않는다)
  await db
    .insert(aiModels)
    .values(
      MODELS.map((m, i) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        tier: m.tier,
        cost: m.cost,
        isDefault: Boolean(m.isDefault),
        enabled: m.enabled ?? true,
        supportsReasoning: true,
        maxOutputTokens: m.maxOutputTokens,
        badge: m.badge ?? "",
        listCost: m.listCost ?? null,
        sortOrder: i,
      })),
    )
    .onConflictDoNothing();

  // 2-1) 이미지 모델 카탈로그
  await db
    .insert(imageModels)
    .values(
      IMAGE_MODELS.map((m, i) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        cost: m.cost,
        sizing: m.sizing,
        aspectRatios: [...m.aspectRatios],
        isDefault: "isDefault" in m && m.isDefault,
        allowsAdult: "allowsAdult" in m && m.allowsAdult,
        sortOrder: i,
      })),
    )
    .onConflictDoNothing();

  // 3) 관리자 · 제작자
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@drip.local";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) throw new Error(".env.local 에 SEED_ADMIN_PASSWORD 를 설정하세요");
  const adminId = await ensureUser({ email: adminEmail, name: "아른 관리자", password: adminPassword, role: "admin" });

  const creatorIds: Record<string, string> = {};
  for (const c of CREATORS) {
    creatorIds[c.key] =
      c.key === "official"
        ? adminId
        : await ensureUser({
            email: `creator-${c.key}@drip.local`,
            name: c.name,
            password: nanoid(24),
            bio: c.bio,
            image: creatorAvatarPath(c.key),
          });
  }
  await db.update(user).set({ name: CREATORS[0].name, bio: CREATORS[0].bio }).where(eq(user.id, adminId));
  await db
    .update(user)
    .set({ image: creatorAvatarPath(CREATORS[0].key) })
    .where(and(eq(user.id, adminId), isNull(user.image)));

  // 4) 샘플 캐릭터 (최초 1회)
  const insertCharacter = async (c: (typeof CHARACTERS)[number]) => {
    // 이미지 파일은 `pnpm art:generate`로 만들어 public/seed/ 에 둔다.
    const images: CharacterImage[] = characterImageList(c.slug).map((img) => ({ id: nanoid(10), ...img }));
    const publishedAt = new Date(Date.now() - c.stats.daysAgo * 24 * 60 * 60 * 1000);
    const [created] = await db
      .insert(characters)
      .values({
        creatorId: creatorIds[c.creator],
        name: c.name,
        description: c.description,
        systemPrompt: c.systemPrompt,
        details: c.details,
        images,
        scenarios: c.scenarios.map((s) => ({ ...s, id: nanoid(10) })),
        keywordBooks: c.keywordBooks.map((k) => ({ ...k, id: nanoid(10) })),
        creatorComment: c.creatorComment ?? "",
        categoryId: c.category,
        status: "published",
        visibility: "public",
        pairing: c.pairing,
        isOfficial: Boolean(c.isOfficial),
        isExclusive: Boolean(c.isExclusive),
        exclusiveSince: c.isExclusive ? publishedAt : null,
        isAdult: Boolean(c.isAdult),
        recommendedModel: c.recommendedModel ?? null,
        chatSettings: c.chatSettings ?? {},
        chatCount: c.stats.chats,
        likeCount: c.stats.likes,
        publishedAt,
        createdAt: publishedAt,
      })
      .returning({ id: characters.id });

    await db.insert(tags).values(c.tags.map((name) => ({ name }))).onConflictDoNothing();
    const tagRows = await db.select().from(tags).where(inArray(tags.name, c.tags));
    await db.insert(characterTags).values(
      c.tags.map((name, i) => ({ characterId: created.id, tagId: tagRows.find((t) => t.name === name)!.id, sortOrder: i })),
    );
    console.log(`[seed] 캐릭터 ${c.name}${c.isAdult ? " (19금)" : ""}`);
  };

  // 같은 이름의 캐릭터가 없을 때만 넣는다. 이전 시드로 만든 DB에도 새 시드 캐릭터가 추가된다
  // (지운 뒤 다시 넣지 않으려면 이름을 바꿔 두면 된다. 운영 DB는 scripts/pivot-content.ts의 SQL로 바꾼다).
  const found = await db
    .select({ name: characters.name })
    .from(characters)
    .where(inArray(characters.name, CHARACTERS.map((c) => c.name)));
  for (const c of CHARACTERS) if (!found.some((f) => f.name === c.name)) await insertCharacter(c);

  // 5) 배너: 기존 이미지 교체 스크립트가 쓰는 BANNERS의 순번은 유지하고 노출 중단 항목은 건너뛴다.
  const all = await db.select({ id: characters.id, name: characters.name }).from(characters);
  for (const type of ["hero", "strip"] as const) {
    const [{ value: existing }] = await db.select({ value: count() }).from(banners).where(eq(banners.type, type));
    if (existing > 0) continue;
    for (const [i, b] of BANNERS.entries()) {
      const imageUrl = bannerImagePath(b.image);
      if (b.type !== type || isRetiredBanner({ type, imageUrl })) continue;
      const target = b.slug ? CHARACTERS.find((c) => c.slug === b.slug) : undefined;
      const characterId = target ? all.find((c) => c.name === target.name)?.id : undefined;
      await db.insert(banners).values({
        type,
        label: b.label,
        title: b.title,
        subtitle: b.subtitle,
        imageUrl,
        href: characterId ? `/character/${characterId}` : (b.href ?? "/"),
        tags: b.tags,
        sortOrder: i,
      });
    }
  }

  // 5-1) 드립 온리 예시 (이전 시드로 만든 DB에도 한 번 적용)
  const [{ value: exclusiveCount }] = await db.select({ value: count() }).from(characters).where(eq(characters.isExclusive, true));
  if (exclusiveCount === 0) {
    const names = CHARACTERS.filter((c) => c.isExclusive).map((c) => c.name);
    if (names.length) {
      await db
        .update(characters)
        .set({ isExclusive: true, exclusiveSince: new Date() })
        .where(inArray(characters.name, names));
    }
  }

  // 6) 홈 섹션 · 공지 · 쿠폰 (최초 1회)
  const [{ value: existingSections }] = await db.select({ value: count() }).from(homeSections);
  if (existingSections === 0) {
    await db.insert(homeSections).values(HOME_SECTIONS.map((h, i) => ({ ...h, sortOrder: i })));
  }
  const [{ value: existingNotices }] = await db.select({ value: count() }).from(notices);
  if (existingNotices === 0) {
    const now = Date.now();
    await db
      .insert(notices)
      .values(NOTICES.map((n, i) => ({ ...n, publishedAt: new Date(now - (NOTICES.length - i) * 86_400_000) })));
  }
  await db
    .insert(coupons)
    .values(COUPONS.map((c) => ({ ...c })))
    .onConflictDoNothing();

  // 7) 대표 태그 (운영자가 아직 고르지 않았을 때만)
  const [{ value: primaryCount }] = await db.select({ value: count() }).from(tags).where(eq(tags.isPrimary, true));
  if (primaryCount === 0) {
    await db.insert(tags).values(PRIMARY_TAGS.map((name) => ({ name }))).onConflictDoNothing();
    for (const [i, name] of PRIMARY_TAGS.entries()) await db.update(tags).set({ isPrimary: true, sortOrder: i }).where(eq(tags.name, name));
  }

  console.log(`[seed] 완료. 관리자 계정: ${adminEmail} (비밀번호는 .env.local 의 SEED_ADMIN_PASSWORD)`);
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});

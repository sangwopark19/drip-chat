import "./env";
import { and, eq, like, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { closeDb, dbDriver, getDb } from "../src/db";
import { banners, characters, user, type CharacterImage } from "../src/db/schema";
import { CHARACTER_ART, bannerImagePath, characterImageList, creatorAvatarPath } from "./art/manifest";
import { BANNERS, CREATORS } from "./seed-data";

/**
 * 이미 시드된 DB의 캐릭터·배너·크리에이터 이미지를 public/seed/ 의 생성 이미지로 바꾼다.
 *   pnpm db:art          반영
 *   pnpm db:art --dry    바꿀 목록만 보여 준다
 *   pnpm db:art --sql    DB에 연결하지 않고 같은 조건의 SQL만 출력한다 (Supabase SQL 편집기 등에서 실행)
 * 예전 시드의 SVG 자리표시(…/seed/<slug>-<감정>.svg, …/seed/banner-<순번>.svg)나 이전에 반영한 시드 이미지일 때만 바꾸고,
 * 크리에이터·관리자가 직접 바꾼 이미지는 건드리지 않는다. 시드 항목은 제목이 아니라 자리표시 파일명으로 찾는다.
 * 운영 DB는 DATABASE_URL로 지정한다.
 */

const dry = process.argv.includes("--dry");

/** 이미지 주소가 어느 시드 캐릭터의 것인지 (예전 SVG 자리표시 또는 반영한 시드 이미지) */
function seedSlugOf(url: string) {
  const slug = url.match(/\/seed\/([a-z0-9-]+)-[0-9A-Fa-f]+\.svg$/)?.[1] ?? url.match(/^\/seed\/characters\/([a-z0-9-]+)\//)?.[1];
  return slug && slug in CHARACTER_ART ? slug : null;
}

/** 배너 이미지 주소가 BANNERS의 몇 번째 항목인지 */
function seedBannerOf(url: string) {
  const index = url.match(/\/seed\/banner-(\d+)\.svg$/)?.[1];
  if (index !== undefined) return BANNERS[Number(index)];
  const key = url.match(/^\/seed\/banners\/([a-z0-9-]+)\.webp$/)?.[1];
  return BANNERS.find((b) => b.image === key);
}

const signature = (images: { url: string; emotion: string }[]) => images.map((i) => `${i.url}|${i.emotion}`).join();

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** 예전 SVG 자리표시만 남아 있는 행을 바꾸는 SQL (다시 실행해도 바뀌지 않는다) */
function printSql() {
  const lines = ["begin;"];
  for (const slug of Object.keys(CHARACTER_ART)) {
    const images = characterImageList(slug).map((img) => ({ id: nanoid(10), ...img }));
    lines.push(
      `update characters set images = ${quote(JSON.stringify(images))}::jsonb`,
      `where images::text like ${quote(`%/seed/${slug}-%`)} and jsonb_array_length(images) > 0`,
      `  and not exists (select 1 from jsonb_array_elements(images) e where (e->>'url') !~ ${quote(`/seed/${slug}-[0-9A-Fa-f]+\\.svg$`)});`,
    );
  }
  for (const [i, b] of BANNERS.entries()) {
    lines.push(
      `update banners set image_url = ${quote(bannerImagePath(b.image))} where type = ${quote(b.type)} and image_url ~ ${quote(`/seed/banner-${i}\\.svg$`)};`,
    );
  }
  for (const c of CREATORS) {
    const where = c.key === "official" ? `name = ${quote(c.name)} and role = 'admin'` : `email = ${quote(`creator-${c.key}@drip.local`)}`;
    lines.push(`update "user" set image = ${quote(creatorAvatarPath(c.key))} where ${where} and image is null;`);
  }
  lines.push("commit;");
  console.log(lines.join("\n"));
}

async function main() {
  if (process.argv.includes("--sql")) return printSql();
  const db = getDb();
  console.log(`[art] 대상 DB: ${dbDriver()}${dry ? " (미리보기)" : ""}`);
  let changed = 0;

  // 1) 캐릭터
  const rows = await db
    .select({ id: characters.id, name: characters.name, images: characters.images })
    .from(characters)
    .where(sql`${characters.images}::text like '%/seed/%'`);
  for (const row of rows) {
    const slugs = new Set(row.images.map((img) => seedSlugOf(img.url)));
    const [slug] = slugs;
    if (slugs.size !== 1 || !slug) {
      console.log(`[art] 건너뜀 · 캐릭터 ${row.name}: 직접 바꾼 이미지가 있어요`);
      continue;
    }
    const next = characterImageList(slug);
    if (signature(row.images) === signature(next)) continue;
    const images: CharacterImage[] = next.map((img) => ({ id: nanoid(10), ...img }));
    if (!dry) await db.update(characters).set({ images }).where(eq(characters.id, row.id));
    console.log(`[art] 캐릭터 ${row.name}: 이미지 ${images.length}장`);
    changed++;
  }

  // 2) 배너
  const bannerRows = await db
    .select({ id: banners.id, title: banners.title, type: banners.type, imageUrl: banners.imageUrl })
    .from(banners)
    .where(like(banners.imageUrl, "%/seed/%"));
  for (const row of bannerRows) {
    const seed = seedBannerOf(row.imageUrl ?? "");
    if (!seed || seed.type !== row.type) continue;
    const url = bannerImagePath(seed.image);
    if (row.imageUrl === url) continue;
    if (!dry) await db.update(banners).set({ imageUrl: url }).where(eq(banners.id, row.id));
    console.log(`[art] 배너 ${row.title}`);
    changed++;
  }

  // 3) 크리에이터 아바타 (이미지가 없을 때만). 공식 계정은 관리자 계정을 쓰므로 이름으로 찾는다.
  for (const c of CREATORS) {
    const where =
      c.key === "official" ? and(eq(user.name, c.name), eq(user.role, "admin")) : eq(user.email, `creator-${c.key}@drip.local`);
    const found = await db.select({ id: user.id, image: user.image }).from(user).where(where);
    for (const u of found) {
      if (u.image) continue;
      if (!dry) await db.update(user).set({ image: creatorAvatarPath(c.key) }).where(eq(user.id, u.id));
      console.log(`[art] 크리에이터 ${c.name} 아바타`);
      changed++;
    }
  }

  console.log(`[art] ${dry ? "바꿀" : "바꾼"} 항목 ${changed}개`);
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});

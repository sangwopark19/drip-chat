import { nanoid } from "nanoid";
import { bannerImagePath, characterImageList } from "./art/manifest";
import { BANNERS, CATEGORIES, CHARACTERS, CREATORS, HOME_SECTIONS, PIVOT_NOTICE, PRIMARY_TAGS, RETIRED_BANNERS, RETIRED_CHARACTERS } from "./seed-data";

/**
 * 이미 시드된 DB(운영)를 BL·HL 여성향 시드 구성으로 바꾸는 SQL을 출력한다. DB에 연결하지 않는다.
 *   pnpm tsx scripts/pivot-content.ts > scripts/ops/2026-10-26-bl-hl-content.sql
 * 마이그레이션 0007(관계 장르 컬럼)을 먼저 적용한 DB에서 한 트랜잭션으로 실행한다. 다시 실행해도 같은 결과가 되게 쓴다.
 * - 카테고리 이름·순서를 시드대로 맞춘다 (없앤 카테고리는 없다). 2026-10-30 시드가 투킷 12종으로 바뀌어, 다시 만들면 새 카테고리를 넣고
 *   시드 캐릭터를 새 id로 옮긴다. 이전 카테고리를 옮기고 지우는 일은 scripts/ops/2026-10-30-tookit-categories.sql이 한다.
 * - 홈 섹션을 시드 구성으로 바꾼다 (관리자가 만든 섹션도 지운다).
 * - 남성향 시드 캐릭터는 목록에서만 숨긴다(moderation hidden). 기존 대화방은 그대로 이어진다.
 * - 새 시드 캐릭터는 같은 이름이 없을 때만 넣고, 남긴 캐릭터까지 관계 장르·카테고리·해시태그를 시드대로 맞춘다.
 *   새 캐릭터의 대화·좋아요 수는 0으로 시작한다(시드의 stats는 개발용 예시 값).
 * - 시드 배너는 이미지 경로로 찾아 바꾸고, 대표 태그를 시드 목록으로 바꾸고, 전환 공지를 고정한다.
 */

const q = (value: string) => `'${value.replaceAll("'", "''")}'`;
const json = (value: unknown) => `${q(JSON.stringify(value))}::jsonb`;

const OFFICIAL = `(select id from "user" where role = 'admin' and name = ${q(CREATORS[0].name)} order by created_at limit 1)`;
const creatorId = (key: string) =>
  key === "official" ? OFFICIAL : `coalesce((select id from "user" where email = ${q(`creator-${key}@drip.local`)}), ${OFFICIAL})`;

const lines: string[] = [
  "-- 생성: pnpm tsx scripts/pivot-content.ts (손으로 고치지 말고 시드를 고친 뒤 다시 만든다)",
  "begin;",
  "",
  "-- 1) 카테고리",
  `insert into categories (id, name, sort_order) values`,
  CATEGORIES.map((c, i) => `  (${q(c.id)}, ${q(c.name)}, ${i})`).join(",\n"),
  "on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order;",
  "",
  "-- 2) 홈 섹션",
  "delete from home_sections;",
  "insert into home_sections (title, kind, param, sort_order) values",
  HOME_SECTIONS.map((h, i) => `  (${q(h.title)}, ${q(h.kind)}, ${q(h.param)}, ${i})`).join(",\n") + ";",
  "",
  "-- 3) 크리에이터 소개",
  ...CREATORS.filter((c) => c.key !== "official").map(
    (c) => `update "user" set bio = ${q(c.bio)} where email = ${q(`creator-${c.key}@drip.local`)};`,
  ),
  `update "user" set bio = ${q(CREATORS[0].bio)} where id = ${OFFICIAL};`,
  "",
  "-- 4) 남성향 시드 캐릭터는 목록에서 숨긴다 (기존 대화는 이어진다)",
  `update characters set moderation = 'hidden' where moderation = 'ok' and name in (${RETIRED_CHARACTERS.map(q).join(", ")})`,
  `  and creator_id in (${OFFICIAL}, ${CREATORS.filter((c) => c.key !== "official").map((c) => `(select id from "user" where email = ${q(`creator-${c.key}@drip.local`)})`).join(", ")});`,
  "",
  "-- 5) 시드 캐릭터: 새 캐릭터는 같은 이름이 없을 때만 넣고, 남긴 캐릭터까지 관계 장르·카테고리·해시태그를 맞춘다",
];

const allTags = [...new Set([...CHARACTERS.flatMap((c) => c.tags), ...PRIMARY_TAGS])];
lines.push(`insert into tags (name) values ${allTags.map((t) => `(${q(t)})`).join(", ")} on conflict (name) do nothing;`);

for (const c of CHARACTERS) {
  const creator = creatorId(c.creator);
  const target = `(select id from characters where name = ${q(c.name)} and creator_id = ${creator} order by created_at limit 1)`;
  const images = characterImageList(c.slug).map((img) => ({ id: nanoid(10), ...img }));
  const publishedAt = `now() - interval '${c.stats.daysAgo} days'`;
  const values = {
    creator_id: creator,
    name: q(c.name),
    description: q(c.description),
    system_prompt: q(c.systemPrompt),
    details: json(c.details),
    images: json(images),
    scenarios: json(c.scenarios.map((s) => ({ ...s, id: nanoid(10) }))),
    keyword_books: json(c.keywordBooks.map((k) => ({ ...k, id: nanoid(10) }))),
    creator_comment: q(c.creatorComment ?? ""),
    category_id: q(c.category),
    status: "'published'",
    visibility: "'public'",
    pairing: q(c.pairing),
    is_official: String(Boolean(c.isOfficial)),
    is_exclusive: String(Boolean(c.isExclusive)),
    exclusive_since: c.isExclusive ? publishedAt : "null",
    is_adult: String(Boolean(c.isAdult)),
    recommended_model: c.recommendedModel ? q(c.recommendedModel) : "null",
    chat_settings: json(c.chatSettings ?? {}),
    published_at: publishedAt,
    created_at: publishedAt,
  };
  lines.push(
    "",
    `-- ${c.name}`,
    `insert into characters (${Object.keys(values).join(", ")})`,
    `  select ${Object.values(values).join(",\n    ")}`,
    `  where not exists (select 1 from characters where name = ${q(c.name)} and creator_id = ${creator});`,
    `update characters set pairing = ${q(c.pairing)}, category_id = ${q(c.category)} where id = ${target};`,
    `delete from character_tags where character_id = ${target};`,
    "insert into character_tags (character_id, tag_id, sort_order)",
    `  select ${target}, t.id, v.ord from (values ${c.tags.map((t, i) => `(${q(t)}, ${i})`).join(", ")}) as v(name, ord) join tags t on t.name = v.name;`,
  );
}

lines.push("", "-- 6) 배너: 숨긴 캐릭터의 시드 배너는 끄고, 나머지 시드 배너는 이미지 경로로 찾아 문구를 바꾸거나 새로 넣는다");
lines.push(`update banners set active = false where image_url in (${RETIRED_BANNERS.map((key) => q(bannerImagePath(key))).join(", ")});`);
for (const [i, b] of BANNERS.entries()) {
  const target = b.slug ? CHARACTERS.find((c) => c.slug === b.slug) : undefined;
  const href = target
    ? `coalesce((select '/character/' || id from characters where name = ${q(target.name)} and creator_id = ${creatorId(target.creator)} limit 1), '/')`
    : q(b.href ?? "/");
  const image = q(bannerImagePath(b.image));
  lines.push(
    `update banners set label = ${q(b.label)}, title = ${q(b.title)}, subtitle = ${q(b.subtitle)}, href = ${href}, tags = ${json(b.tags)}, active = true, sort_order = ${i}`,
    `  where type = ${q(b.type)} and image_url = ${image};`,
    `insert into banners (type, label, title, subtitle, image_url, href, tags, sort_order)`,
    `  select ${q(b.type)}, ${q(b.label)}, ${q(b.title)}, ${q(b.subtitle)}, ${image}, ${href}, ${json(b.tags)}, ${i}`,
    `  where not exists (select 1 from banners where type = ${q(b.type)} and image_url = ${image});`,
  );
}

lines.push("", "-- 7) 대표 태그");
lines.push("update tags set is_primary = false, sort_order = 0 where is_primary;");
for (const [i, t] of PRIMARY_TAGS.entries()) lines.push(`update tags set is_primary = true, sort_order = ${i} where name = ${q(t)};`);

lines.push("", "-- 8) 전환 공지 (같은 제목이 없을 때만, 다른 고정 공지는 고정을 푼다)");
lines.push(
  `update notices set pinned = false where pinned and title <> ${q(PIVOT_NOTICE.title)};`,
  `insert into notices (category, title, body, pinned, published_at)`,
  `  select ${q(PIVOT_NOTICE.category)}, ${q(PIVOT_NOTICE.title)}, ${q(PIVOT_NOTICE.body)}, ${PIVOT_NOTICE.pinned}, now()`,
  `  where not exists (select 1 from notices where title = ${q(PIVOT_NOTICE.title)});`,
);

lines.push("", "commit;", "");
console.log(lines.join("\n"));

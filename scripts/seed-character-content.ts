import { nanoid } from "nanoid";
import { characterImageList } from "./art/manifest";
import { CHARACTERS, CREATORS } from "./seed-data";

/**
 * 이미 시드된 DB(운영)에 공식 시드 캐릭터를 slug로 골라 더하는 SQL을 출력한다. DB에 연결하지 않는다.
 *   pnpm -s tsx scripts/seed-character-content.ts wedding-planner-reunion > scripts/ops/2026-11-11-doh-jaeyun-seed-character.sql
 * scripts/gl-seed-content.ts(GL 8작)와 같은 방식에 권장 모델·채팅 설정·이미지 코드·비공개 에셋을 함께 넣는다.
 * 그림은 public/seed/ 정적 파일이라 코드 배포 뒤에 실행한다. 한 트랜잭션이고, 같은 이름의 공식 캐릭터가 이미 있으면 건너뛰어
 * 두 번 실행해도 결과가 같다. 대화·좋아요 수는 0에서 시작한다(시드의 stats는 개발용 예시 값).
 */

const slugs = process.argv.slice(2);
if (!slugs.length) throw new Error("캐릭터 slug를 하나 이상 주세요");
const targets = slugs.map((slug) => {
  const c = CHARACTERS.find((x) => x.slug === slug);
  if (!c) throw new Error(`시드 캐릭터가 없습니다: ${slug}`);
  if (c.creator !== "official") throw new Error(`공식 계정 캐릭터만 넣습니다: ${slug}`);
  return c;
});

const q = (value: string) => `'${value.replaceAll("'", "''")}'`;
const json = (value: unknown) => `${q(JSON.stringify(value))}::jsonb`;
const OFFICIAL = `(select id from "user" where role = 'admin' and name = ${q(CREATORS[0].name)} order by created_at limit 1)`;

const lines: string[] = [
  `-- 아른 공식 시드 캐릭터 추가: ${targets.map((c) => c.name).join(", ")}. 코드 배포(그림 파일) 뒤 실행, 한 트랜잭션, 두 번 실행해도 결과가 같다.`,
  `-- 생성: pnpm -s tsx scripts/seed-character-content.ts ${slugs.join(" ")} (손으로 고치지 말고 시드를 고친 뒤 다시 만든다)`,
  "-- 되돌리기: 관리자 화면에서 숨기거나, 대화가 없으면 위 이름의 공식 캐릭터를 지운다.",
  `-- 실행 후 확인: SELECT name, pairing, visibility, status, jsonb_array_length(images) FROM characters WHERE name IN (${targets.map((c) => q(c.name)).join(", ")});`,
  "",
  "begin;",
  "set local lock_timeout = '5s';",
  "set local statement_timeout = '60s';",
  "",
  `insert into tags (name) values ${[...new Set(targets.flatMap((c) => c.tags))].map((t) => `(${q(t)})`).join(", ")} on conflict (name) do nothing;`,
];

for (const c of targets) {
  const exists = `select 1 from characters where name = ${q(c.name)} and creator_id = ${OFFICIAL}`;
  const values = {
    creator_id: OFFICIAL,
    name: q(c.name),
    description: q(c.description),
    system_prompt: q(c.systemPrompt),
    details: json(c.details),
    images: json(characterImageList(c.slug).map((img) => ({ id: nanoid(10), ...img }))),
    scenarios: json(c.scenarios.map((s) => ({ ...s, id: nanoid(10) }))),
    keyword_books: json(c.keywordBooks.map((k) => ({ ...k, id: nanoid(10) }))),
    creator_comment: q(c.creatorComment ?? ""),
    category_id: q(c.category),
    status: "'published'",
    visibility: "'public'",
    pairing: q(c.pairing),
    is_official: String(Boolean(c.isOfficial)),
    is_adult: String(Boolean(c.isAdult)),
    recommended_model: c.recommendedModel ? q(c.recommendedModel) : "null",
    chat_settings: json(c.chatSettings ?? {}),
    published_at: "now()",
  };
  lines.push(
    "",
    `-- ${c.name}`,
    "with new_character as (",
    `  insert into characters (${Object.keys(values).join(", ")})`,
    `  select ${Object.values(values).join(",\n    ")}`,
    `  where not exists (${exists})`,
    "  returning id",
    ")",
    "insert into character_tags (character_id, tag_id, sort_order)",
    "  select new_character.id, t.id, v.ord",
    "  from new_character",
    `  cross join (values ${c.tags.map((t, i) => `(${q(t)}, ${i})`).join(", ")}) as v(name, ord)`,
    "  join tags t on t.name = v.name;",
  );
}

lines.push("", "commit;", "");
console.log(lines.join("\n"));

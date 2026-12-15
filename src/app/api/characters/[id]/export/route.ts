import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { characters, characterTags, tags } from "@/db/schema";
import { splitIntroduction } from "@/lib/character-intro";
import { APP_NAME } from "@/lib/config";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { loadLinkedWorldDraft } from "@/lib/worlds/linked";

/*
 * 데이터 이동권(정책안 v2.8 3.2): 제작자가 내 캐릭터의 설정·프롬프트·시작 상황·로어북·이미지(썸네일 포함) 주소를 JSON 파일로 내려받는다.
 * 본인 캐릭터만(지운 캐릭터 제외) 받는다. 탈퇴 대기 중에도 대기 화면에서 받을 수 있다. 형식은 format/version으로 구분해 나중에 가져오기에 쓴다.
 */

const EXPORT_FORMAT = "areun-character";
const EXPORT_VERSION = 2;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: RouteContext<"/api/characters/[id]/export">) {
  const current = (await getCurrentUser()) ?? (await getPendingWithdrawal());
  if (!current) return Response.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await ctx.params;
  if (!uuid.test(id)) return Response.json({ error: "캐릭터를 찾을 수 없어요" }, { status: 404 });
  const [c] = await db.select().from(characters).where(eq(characters.id, id));
  if (!c || c.creatorId !== current.id || c.status === "deleted") return Response.json({ error: "캐릭터를 찾을 수 없어요" }, { status: 404 });
  const tagRows = await db
    .select({ name: tags.name })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .where(eq(characterTags.characterId, c.id))
    .orderBy(asc(characterTags.sortOrder));
  // 연결한 세계관(내 세계관)의 글·로어북도 이 작품의 설정이라 함께 내려준다. 제작자 본인의 자료라 심사 전이어도 최신 내용이다.
  const world = await loadLinkedWorldDraft(c);

  const body = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    service: APP_NAME,
    exportedAt: new Date().toISOString(),
    character: {
      name: c.name,
      tagline: c.tagline,
      ...splitIntroduction(c),
      systemTemplate: c.systemTemplate,
      systemPrompt: c.systemPrompt,
      scenarios: c.scenarios,
      keywordBooks: c.keywordBooks,
      cast: c.cast,
      images: c.images,
      coverImage: c.coverImage,
      ...(c.imageCrops ? { imageCrops: c.imageCrops } : {}),
      creatorComment: c.creatorComment,
      categoryId: c.categoryId,
      pairing: c.pairing,
      tags: tagRows.map((t) => t.name),
      isAdult: c.isAdult,
      nonCommercial: c.nonCommercial,
      recommendedModel: c.recommendedModel,
      chatSettings: c.chatSettings,
      ...(world ? { world } : {}),
    },
  };
  const filename = `${(c.name || "character").replace(/[\\/:*?"<>|]/g, "_").slice(0, 40)}.json`;
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "no-store",
    },
  });
}

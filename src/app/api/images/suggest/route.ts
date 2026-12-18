import { consentError, trialConsent } from "@/lib/mobile/auth/trial";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { characters, type CharacterDetails } from "@/db/schema";
import { CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { suggestImagePrompt } from "@/lib/images";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { DRAFT_LIMITS } from "@/lib/validation/character";

/*
 * 이미지 프롬프트 자동 생성.
 * characterId(내 캐릭터) 또는 저장 전 초안 정보(character)로 사용자가 읽고 다듬을 한국어 프롬프트를 만든다.
 * 그릴 때 generateImages가 이미지 모델용 영어로 옮긴다.
 */

const loose = (max: number) => z.string().max(max * 2).catch("");

const requestSchema = z.object({
  characterId: z.uuid().nullable().optional(),
  character: z
    .object({
      name: loose(40),
      description: loose(CHARACTER_DESCRIPTION_MAX),
      // 새 상세 정보(칩 목록)와 이전 형식(문자열)을 모두 받는다.
      details: z
        .record(z.string(), z.union([z.string().max(DRAFT_LIMITS.detailInfo * 2), z.array(z.string().max(DRAFT_LIMITS.detailTag * 2)).max(20)]))
        .catch({}),
    })
    .optional(),
  keywords: z.array(z.string().max(60)).max(30).catch([]),
  gender: z.string().max(10).catch(""),
  /** 감정·상황 등 장면 힌트 */
  scene: z.string().max(800).catch(""),
});

const error = (message: string, status = 400) => Response.json({ error: message }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return error("로그인이 필요합니다", 401);
  if (process.env.MOBILE_CONFIG && (!(await trialConsent(current.id, "image")))) return consentError();
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error("잘못된 요청입니다");
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return error("잘못된 요청입니다");
  const input = parsed.data;

  let source = input.character;
  let characterId: string | null = null;
  if (input.characterId) {
    const [row] = await db
      .select({ name: characters.name, description: characters.description, details: characters.details, status: characters.status })
      .from(characters)
      .where(and(eq(characters.id, input.characterId), eq(characters.creatorId, current.id)));
    if (!row || row.status === "deleted") return error("캐릭터를 찾을 수 없어요", 404);
    source = { name: row.name, description: row.description, details: row.details };
    characterId = input.characterId;
  }
  if (!source?.name.trim() && !source?.description.trim() && !input.keywords.length && !input.scene.trim()) {
    return error("캐릭터를 고르거나 키워드를 먼저 입력해 주세요");
  }
  if (!(await rateLimit(`image-suggest:${current.id}`, 30, 600))) {
    return error("자동 생성을 너무 자주 요청했어요. 잠시 후 다시 시도해 주세요", 429);
  }

  try {
    const prompt = await suggestImagePrompt({
      name: source?.name.trim() || "오리지널 캐릭터",
      description: source?.description ?? "",
      details: promptDetails(source?.details ?? {}),
      keywords: input.keywords,
      gender: input.gender,
      scene: input.scene || undefined,
      korean: true,
      usage: { userId: current.id, characterId },
    });
    return Response.json({ prompt });
  } catch (err) {
    console.error("[images/suggest]", err);
    return error("프롬프트를 만들지 못했어요. 잠시 후 다시 시도해 주세요", 502);
  }
}

/** 이미지 프롬프트는 이전 상세 정보 칸(성별·나이·외모·직업)을 읽는다. 2026-10-30 새 상세 정보의 직업 칩을 직업 칸으로 넘긴다 */
function promptDetails(details: CharacterDetails): CharacterDetails {
  const jobs = Array.isArray(details.jobs) ? details.jobs.join(", ") : "";
  return !details.job && jobs ? { ...details, job: jobs } : details;
}

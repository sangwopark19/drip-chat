import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { IMAGE_KEYWORD_MAX_LENGTH, IMAGE_KEYWORDS_MAX, IMAGE_PROMPT_MAX } from "@/components/ai-image/constants";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { generateImages, IMAGE_MAX_COUNT, ImageGenerationError } from "@/lib/images";
import { isSuspended } from "@/lib/moderation";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

/*
 * AI 이미지 생성 (AI 이미지 화면·캐릭터 제작 화면).
 * 차감·저장·기록·실패분 환불은 lib/images.ts generateImages가 처리한다.
 * 이미지 한 장에 최대 110초가 걸릴 수 있어 실행 시간을 넉넉히 둔다.
 */
export const maxDuration = 300;

const requestSchema = z.object({
  prompt: z.string().trim().max(IMAGE_PROMPT_MAX, `프롬프트는 ${IMAGE_PROMPT_MAX.toLocaleString()}자까지 쓸 수 있어요`),
  keywords: z
    .array(z.string().trim().max(IMAGE_KEYWORD_MAX_LENGTH * 3))
    .max(IMAGE_KEYWORDS_MAX, `키워드는 ${IMAGE_KEYWORDS_MAX}개까지 고를 수 있어요`)
    .catch([]),
  gender: z.enum(["female", "male", ""]).catch(""),
  style: z.string().max(40).catch(""),
  aspectRatio: z.string().max(10).optional(),
  count: z.number().int().min(1).max(IMAGE_MAX_COUNT).catch(1),
  modelId: z.string().max(100).nullable().optional(),
  characterId: z.uuid().nullable().optional(),
  adult: z.boolean().catch(false),
});

const GENDER_TERMS = { female: "adult woman", male: "adult man", "": "" } as const;

const error = (message: string, status = 400, code?: string) => Response.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return error("로그인이 필요합니다", 401);
  if (isSuspended(current)) return error("이용이 제한된 계정이에요", 403, "SUSPENDED");

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error("잘못된 요청입니다");
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  const input = parsed.data;

  const prompt = [GENDER_TERMS[input.gender], input.prompt, ...input.keywords.filter(Boolean)]
    .filter(Boolean)
    .join(", ")
    .slice(0, IMAGE_PROMPT_MAX);
  if (!input.prompt && !input.keywords.length) return error("프롬프트나 키워드를 입력하세요");

  // 캐릭터를 고르면 내 캐릭터인지 확인한다 (다른 사람 캐릭터로는 기록하지 않는다).
  let characterId: string | null = null;
  if (input.characterId) {
    const [row] = await db
      .select({ id: characters.id, status: characters.status })
      .from(characters)
      .where(and(eq(characters.id, input.characterId), eq(characters.creatorId, current.id)));
    if (row && row.status !== "deleted") characterId = row.id;
  }

  try {
    const result = await generateImages({
      userId: current.id,
      modelId: input.modelId,
      prompt,
      aspectRatio: input.aspectRatio,
      count: input.count,
      style: input.style,
      characterId,
      allowAdult: input.adult && canSeeAdult(current),
    });
    return Response.json({ ...result, prompt });
  } catch (err) {
    if (err instanceof ImageGenerationError) return error(err.message, err.status, err.code);
    console.error("[images/generate]", err);
    return error("이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요", 500);
  }
}

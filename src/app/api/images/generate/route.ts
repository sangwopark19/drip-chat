import { consentError, trialConsent } from "@/lib/mobile/auth/trial";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { IMAGE_KEYWORD_MAX_LENGTH, IMAGE_KEYWORDS_MAX, IMAGE_PROMPT_MAX } from "@/components/ai-image/constants";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { loadReferenceImage } from "@/lib/chat/scene-image";
import { IMAGE_RATIOS } from "@/lib/image-styles";
import { generateImages, IMAGE_MAX_COUNT, ImageGenerationError, PRO_IMAGE, resolveTierModel } from "@/lib/images";
import { isSuspended } from "@/lib/moderation";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

/*
 * AI 이미지 생성 (AI 이미지 화면·캐릭터 제작 화면). 그림체·인물 성별·구도·장수는 두 방식이 같이 쓴다.
 * 문장으로(pro): 장면 설명(+참고 그림)으로 그리고 장당 130드립. 키워드로(normal): 키워드로 가장 싼 일반 모델을 쓰고 그 모델 가격.
 * 차감·저장·기록·실패분 환불은 lib/images.ts generateImages가 처리한다.
 * 이미지 한 장에 최대 110초가 걸릴 수 있어 실행 시간을 넉넉히 둔다.
 */
export const maxDuration = 300;

const requestSchema = z.object({
  tier: z.enum(["pro", "normal"]).catch("pro"),
  prompt: z.string().trim().max(IMAGE_PROMPT_MAX, `프롬프트는 ${IMAGE_PROMPT_MAX.toLocaleString()}자까지 쓸 수 있어요`).catch(""),
  keywords: z
    .array(z.string().trim().max(IMAGE_KEYWORD_MAX_LENGTH))
    .max(IMAGE_KEYWORDS_MAX, `키워드는 ${IMAGE_KEYWORDS_MAX}개까지 등록할 수 있어요`)
    .catch([]),
  gender: z.enum(["female", "male", ""]).catch(""),
  style: z.string().max(40).catch(""),
  aspectRatio: z.enum(IMAGE_RATIOS).catch("1:1"),
  count: z.number().int().min(1).max(IMAGE_MAX_COUNT).catch(1),
  characterId: z.uuid().nullable().optional(),
  /** 레퍼런스 이미지 (프로만, 이 서비스 저장소의 이미지 주소) */
  referenceUrl: z.string().max(1000).nullable().optional(),
  adult: z.boolean().catch(false),
});

const GENDER_TERMS = { female: "adult woman", male: "adult man", "": "" } as const;

const error = (message: string, status = 400, code?: string) => Response.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return error("로그인이 필요합니다", 401);
  if (process.env.MOBILE_CONFIG && (!(await trialConsent(current.id, "image")))) return consentError();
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
  const pro = input.tier === "pro";
  const keywords = input.keywords.filter(Boolean);

  // 문장 방식은 장면 설명, 키워드 방식은 키워드가 있어야 한다. 기록에는 성별 표현을 앞에 붙인 프롬프트(키워드는 쉼표로 이은 것)를 남긴다.
  if (pro ? !input.prompt : !keywords.length) return error(pro ? "장면을 적어 주세요" : "키워드를 하나 이상 골라 주세요");
  const prompt = [GENDER_TERMS[input.gender], ...(pro ? [input.prompt] : keywords)].filter(Boolean).join(", ").slice(0, IMAGE_PROMPT_MAX);

  // 캐릭터를 고르면 내 캐릭터인지 확인한다 (다른 사람 캐릭터로는 기록하지 않는다).
  let characterId: string | null = null;
  if (input.characterId) {
    const [row] = await db
      .select({ id: characters.id, status: characters.status })
      .from(characters)
      .where(and(eq(characters.id, input.characterId), eq(characters.creatorId, current.id)));
    if (row && row.status !== "deleted") characterId = row.id;
  }

  const adult = input.adult && canSeeAdult(current);
  const tier = await resolveTierModel(input.tier, adult);
  if (!tier) return error("지금은 이 방식으로 이미지를 만들 수 없어요", 503);

  // 레퍼런스 이미지는 프로 생성에서만, 저장소에 있는 이미지만 읽는다 (임의 외부 주소는 받지 않는다).
  let reference: { image: Uint8Array; models: string[] } | undefined;
  if (pro && input.referenceUrl && !tier.model.allowsAdult) {
    const image = await loadReferenceImage(input.referenceUrl, new URL(req.url).origin);
    if (!image) return error("레퍼런스 이미지를 불러오지 못했어요. 다른 이미지를 첨부해 주세요");
    reference = { image, models: [PRO_IMAGE.editModel] };
  }

  try {
    const result = await generateImages({
      userId: current.id,
      model: tier.model,
      cost: tier.cost,
      quality: tier.quality,
      prompt,
      aspectRatio: input.aspectRatio,
      count: input.count,
      style: input.style,
      characterId,
      allowAdult: adult,
      reference,
      description: `AI 이미지 ${pro ? "문장" : "키워드"} 생성 ${input.count}장`,
    });
    return Response.json({ ...result, prompt });
  } catch (err) {
    if (err instanceof ImageGenerationError) return error(err.message, err.status, err.code);
    console.error("[images/generate]", err);
    return error("이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요", 500);
  }
}

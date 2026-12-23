import { eq } from "drizzle-orm";
import { db } from "@/db";
import { categories } from "@/db/schema";
import { buildGeneratePrompt, generateBlocker } from "@/lib/ai/character-generate";
import { generateInput, generateRequest, mockGenerate, parseGenerateAnswer } from "@/lib/ai/generate-fields";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { isSuspended } from "@/lib/moderation-options";
import { allowFeature } from "@/lib/rate-limit";
import { canPublishAdult, getCurrentUser } from "@/lib/session";

/*
 * 캐릭터 제작 화면의 "AI 자동 생성" 버튼 (투킷처럼 무료).
 * 요청 { kind, draft, scenarioIndex? } → 응답
 *   profile: { name, description } (이름·소개를 새로 씀) / systemPrompt: { systemPrompt } (템플릿별, 커스텀은 400)
 *   details: { details } (새 상세 정보 형식) / scenario: { situation, firstMessage } (draft.scenarios[scenarioIndex])
 * 포인트는 차감하지 않으므로 입력·출력 크기를 제한하고 사용자별 요청 수를 막는다(allowFeature "generate").
 */

/** 제작 화면은 초안 전체를 보낸다 (이미지·로어북 포함) */
const MAX_BODY_CHARS = 256 * 1024;

const errorResponse = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse("로그인이 필요합니다", 401);
  if (isSuspended(current)) return errorResponse("이용이 정지된 계정이에요", 403);

  const raw = await req.text();
  if (raw.length > MAX_BODY_CHARS) return errorResponse("요청 내용이 너무 깁니다", 413);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return errorResponse("잘못된 요청입니다");
  }
  const parsed = generateRequest.safeParse(json);
  if (!parsed.success) return errorResponse("잘못된 요청입니다");
  const { kind, draft: raws } = parsed.data;

  const [category] = raws.categoryId
    ? await db.select({ name: categories.name }).from(categories).where(eq(categories.id, raws.categoryId))
    : [];
  const input = generateInput(parsed.data, category?.name ?? "");
  const blocker = generateBlocker(input);
  if (blocker) return errorResponse(blocker);
  if (!(await allowFeature(current.id, "generate"))) {
    return errorResponse("AI 자동 생성을 너무 자주 쓰고 있어요. 잠시 후 다시 시도해 주세요", 429);
  }

  if (isMockMode()) return Response.json(mockGenerate(input));

  const allowAdult = input.draft.isAdult && canPublishAdult(current);
  const { system, prompt, maxOutputTokens } = buildGeneratePrompt(input, allowAdult);
  let output: string;
  try {
    const { model, providerOptions } = utilityModel();
    const result = await generateTextWithUsage(
      {
        model,
        providerOptions,
        instructions: system,
        prompt,
        maxOutputTokens,
        temperature: 0.8,
        abortSignal: req.signal,
      },
      { kind: "generate", userId: current.id },
    );
    output = result.text;
  } catch (error) {
    console.error("[characters/generate]", error);
    return errorResponse("AI 생성에 실패했어요. 잠시 후 다시 시도해 주세요", 502);
  }

  const result = parseGenerateAnswer(kind, output);
  return result ? Response.json(result) : errorResponse("AI 응답을 해석하지 못했어요. 다시 시도해 주세요", 502);
}

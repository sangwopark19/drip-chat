import { z } from "zod";
import { buildCastCandidatesPrompt, parseCastCandidates } from "@/lib/ai/cast-candidates";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { parseCastBlocks, type CastCandidate } from "@/lib/cast-import";
import { CAST_CANDIDATES_DAILY_LIMIT, CAST_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX, KEYWORD_BOOKS_MAX } from "@/lib/config";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay } from "@/lib/points";
import { rateLimit, releaseRateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

/*
 * 제작 화면 '등장인물' 탭의 「AI로 후보 찾기」.
 * 요청 { name, systemPrompt, keywordBooks, existing } → 응답 { candidates: CastCandidate[] }
 * 메인 프롬프트와 로어북에서 이름 있는 인물을 찾아 인물 카드 후보로 돌려준다. 후보는 화면에서 제작자가 고르고 고친 뒤에만 카드가 되고,
 * 이 라우트는 아무것도 저장하지 않는다. 포인트를 차감하지 않으므로 입력 크기와 사용자별 하루 횟수를 제한한다.
 * 하루는 한국 날짜 기준이고(자정에 다시 찬다), 모델 호출이나 응답 해석이 실패한 요청은 횟수에서 뺀다.
 */

const MAX_BODY_CHARS = 256 * 1024;
const loose = (max: number) => z.string().max(max * 2).catch("");

const requestSchema = z.object({
  name: loose(CHARACTER_NAME_MAX),
  systemPrompt: loose(CHARACTER_PROMPT_MAX),
  keywordBooks: z
    .array(z.object({ title: loose(100).optional(), keywords: z.array(z.string().max(100)).max(20).catch([]), content: loose(2000) }))
    .max(KEYWORD_BOOKS_MAX)
    .catch([]),
  existing: z.array(z.string().max(100)).max(CAST_MAX * 4).catch([]),
});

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
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return errorResponse("잘못된 요청입니다");
  const input = parsed.data;
  if (!input.systemPrompt.trim() && !input.keywordBooks.some((b) => b.content.trim())) {
    return errorResponse("캐릭터 설정이나 로어북을 먼저 입력해 주세요");
  }
  // 키에 한국 날짜를 넣어 자정에 새로 센다 (창은 하루보다 조금 길게 두고, 지난 키는 cron이 치운다).
  const limitKey = `cast-candidates:${current.id}:${kstDay()}`;
  if (!(await rateLimit(limitKey, CAST_CANDIDATES_DAILY_LIMIT, 90_000))) {
    return errorResponse(`AI로 후보 찾기는 하루 ${CAST_CANDIDATES_DAILY_LIMIT}번까지 쓸 수 있어요. 내일 다시 시도해 주세요`, 429);
  }

  const skip = [input.name, ...input.existing];
  if (isMockMode()) return Response.json({ candidates: mockCandidates(input.systemPrompt) });

  const { system, prompt, maxOutputTokens } = buildCastCandidatesPrompt(input);
  let output: string;
  try {
    const { model, providerOptions } = utilityModel();
    const result = await generateTextWithUsage(
      { model, providerOptions, instructions: system, prompt, maxOutputTokens, temperature: 0.2, abortSignal: req.signal },
      { kind: "generate", userId: current.id },
    );
    output = result.text;
  } catch (error) {
    console.error("[characters/cast/candidates]", error);
    await releaseRateLimit(limitKey);
    return errorResponse("AI로 후보를 찾지 못했어요. 잠시 후 다시 시도해 주세요", 502);
  }
  const candidates = parseCastCandidates(output, skip);
  if (!candidates) {
    await releaseRateLimit(limitKey);
    return errorResponse("AI 응답을 해석하지 못했어요. 다시 시도해 주세요", 502);
  }
  return Response.json({ candidates });
}

/** 개발용 모의 응답 (VENICE_API_KEY가 없을 때): 프롬프트의 등장인물 블록을 읽거나 예시 한 명을 돌려준다 */
function mockCandidates(systemPrompt: string): CastCandidate[] {
  const blocks = parseCastBlocks(systemPrompt).map((block) => ({
    name: block.name,
    aliases: block.aliases,
    keywords: block.keywords,
    role: block.role,
    profile: block.profile,
    speech: block.speech,
    relations: block.relations,
  }));
  if (blocks.length) return blocks.slice(0, CAST_MAX);
  return [
    {
      name: "한별",
      aliases: ["별이"],
      keywords: ["옆 카페"],
      role: "옆 카페 사장. 두 사람 사이를 몰래 응원한다",
      profile: "수다스럽고 눈치가 빠르다. (모의 결과입니다. VENICE_API_KEY를 설정하면 실제 AI가 찾아요.)",
      speech: '"어머, 또 왔네? 오늘은 뭐 마실래?"',
      relations: "",
    },
  ];
}

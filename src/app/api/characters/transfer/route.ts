import { Output } from "ai";
import { AI_TRANSFER_LIMIT } from "@/lib/creation";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { mockTransfer, ideaInstructions, parseIdea, parseTransferAnswer, transferInput, TRANSFER_INSTRUCTIONS } from "@/lib/ai/transfer";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { isSuspended } from "@/lib/moderation-options";
import { allowFeature } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

function fail(error: string, status: number) {
  return Response.json({ error }, { status });
}

/** 제작자가 AI 정리 또는 아이디어 초안을 선택한 경우에만 호출한다. 이 단계에서는 작품이나 원문을 보관하지 않는다. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("로그인이 필요합니다.", 401);
  if (isSuspended(user) || !user.canCreateCharacter) return fail("작품을 만들 수 있는 계정인지 확인해 주세요.", 403);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail("잘못된 요청입니다.", 415);
  if (Number(req.headers.get("content-length")) > AI_TRANSFER_LIMIT * 6 + 128) return fail("원문을 나눠서 보내 주세요.", 413);

  const input = transferInput.safeParse(await req.json().catch(() => null));
  if (!input.success) return fail("입력한 글의 길이를 확인해 주세요. 주소만으로는 초안을 만들 수 없어요.", 400);
  if (!(await allowFeature(user.id, "generate"))) return fail("AI 정리와 자동 생성을 잠시 후 다시 시도해 주세요.", 429);
  const { idea, source } = input.data;
  if (isMockMode()) return Response.json(mockTransfer(idea));
  try {
    const { model, providerOptions } = utilityModel();
    const answer = await generateTextWithUsage({
      model, providerOptions, output: Output.json(), instructions: idea ? ideaInstructions(idea) : TRANSFER_INSTRUCTIONS,
      prompt: JSON.stringify({ source }),
      temperature: idea ? 0.75 : 0.1, maxOutputTokens: 4200, abortSignal: req.signal,
    }, { kind: "generate", userId: user.id });
    const data = idea ? parseIdea(answer.text, idea) : parseTransferAnswer(answer.text, source);
    if (!data) return fail(idea ? "초안을 완성하지 못했어요. 다시 만들어 주세요." : "정리한 내용을 읽지 못했어요. 원문을 나누거나 변환 미리보기를 이용해 주세요.", 502);
    return Response.json({ data }, { headers: { "cache-control": "no-store" } });
  } catch {
    // 원문이나 모델 응답이 로그에 남지 않게 한다.
    return fail("AI 정리에 실패했어요. 잠시 후 다시 시도해 주세요.", 502);
  }
}

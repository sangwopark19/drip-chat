import { Output } from "ai";
import { AI_TRANSFER_LIMIT } from "@/lib/creation";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { ideaInstructions, parseIdea, parseTransferAnswer, transferInput, TRANSFER_INSTRUCTIONS } from "@/lib/ai/transfer";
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
  if (isMockMode()) {
    if (idea === "game") return Response.json({ mock: true, data: {
      name: "등대의 마지막 불빛", publicDescription: "폭풍이 오기 전, 불 꺼진 등대를 다시 밝혀야 한다.",
      systemPrompt: "등대지기는 지도에서 없어진 해안 마을을 지킨다. 두 번째 종이 울린 뒤 조수의 방향이 바뀐다.",
      situation: "선착장 끝에 선 등대지기가 손짓한다.", firstMessage: "불을 켜려면 먼저 열쇠를 찾아야 해요. 어디부터 볼까요?",
      goal: "폭풍이 오기 전에 등대 점등", rules: "열쇠의 단서를 찾을 때마다 경험치 25를 얻는다. 위험한 길에서는 먼저 징후를 보여 준다.",
    } });
    return Response.json({ mock: true, data: {
      name: "비 오는 날의 서점", publicDescription: "비를 피해 들어간 서점에서 오래된 편지를 발견했다.",
      systemPrompt: "서점 주인은 편지의 주인을 알고 있다. 독자가 묻기 전까지 단서를 남기되 정답을 말하지 않는다.",
      situation: "책 사이에서 봉투가 떨어졌다.", firstMessage: "어디서 그걸 찾았어요?",
    } });
  }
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

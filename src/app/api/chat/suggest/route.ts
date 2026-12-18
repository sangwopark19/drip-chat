import { consentError, trialConsent } from "@/lib/mobile/auth/trial";
import { z } from "zod";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { buildChatContext, resolvePersona } from "@/lib/chat/context";
import { withJosa } from "@/lib/josa";
import { canViewCharacter, getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { adultContentLevelFor, getCurrentUser } from "@/lib/session";
import { isSuspended } from "@/lib/moderation-options";
import { allowFeature } from "@/lib/rate-limit";
import { activeStatusWindow, withoutStatusWindow } from "@/lib/status-window";
import { castNamedText } from "@/lib/cast-format";

export const maxDuration = 60;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  /** suggest: 추천답변 3개, impersonate: 사용자 대신 다음 대사 쓰기 */
  mode: z.enum(["suggest", "impersonate"]),
  draft: z.string().max(1000).optional(),
});

/** 추천답변 · 대신 쓰기 (보조 모델 사용, 드립 차감 없음) */
export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다" }, { status: 401 });
  if (process.env.MOBILE_CONFIG && (!(await trialConsent(current.id, "chat_memory")))) return consentError();
  if (isSuspended(current)) return Response.json({ error: "이용이 정지된 계정이에요" }, { status: 403 });
  if (!(await allowFeature(current.id, "suggest"))) {
    return Response.json({ error: "추천을 너무 자주 받고 있어요. 잠시 후 다시 시도해 주세요" }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "잘못된 요청입니다" }, { status: 400 });

  const room = await getRoomForUser(parsed.data.roomId, current.id);
  if (!room) return Response.json({ error: "대화방을 찾을 수 없습니다" }, { status: 404 });
  const character = await getCharacter(room.characterId);
  if (!character || !canViewCharacter(character, current)) return Response.json({ error: "권한이 없습니다" }, { status: 403 });

  if (isMockMode()) {
    return parsed.data.mode === "suggest"
      ? Response.json({ suggestions: ["*조용히 고개를 끄덕인다* 계속 얘기해 줘.", "그게 무슨 뜻이야?", "*주변을 둘러본다* 여긴 어디지?"] })
      : Response.json({ text: "*잠시 망설이다 입을 연다* 저기, 나도 하고 싶은 말이 있어." });
  }

  const persona = await resolvePersona(room);
  const { system, context, turns } = await buildChatContext({
    room,
    character,
    persona,
    memoryLimit: 12,
    adultLevel: await adultContentLevelFor(current, character.isAdult),
  });
  const statusWindow = Boolean(activeStatusWindow(character.chatSettings?.statusWindow));
  const transcript = turns
    // 캐릭터 답변의 화자 표시(@이름@)는 `이름: ` 으로 바꿔 넘긴다 (보조 모델이 표시를 따라 쓰지 않고 누가 한 말인지 읽게).
    .map((t) => {
      const content = withoutStatusWindow(t.content.replace(/<status[^>]*>/g, ""), statusWindow).trim();
      return t.role === "user" ? `${persona.name}: ${content}` : `${character.name}: ${castNamedText(content, character.cast, character.name, persona.name)}`;
    })
    .join("\n\n");

  const instruction =
    parsed.data.mode === "suggest"
      ? `위 대화에서 ${withJosa(persona.name, "가")} 다음에 할 법한 답변 3개를 서로 다른 방향(호응/질문/돌발 행동)으로 만들어라. 각 답변은 60자 이내, 행동은 *별표*로 감싼다. JSON 배열(문자열 3개)만 출력한다.`
      : `위 대화에서 ${persona.name}의 다음 대사·행동을 ${persona.name}의 입장에서 2~3문장으로 써라. 행동은 *별표*, 대사는 큰따옴표로 감싼다.${parsed.data.draft ? ` 다음 초안을 살려서 다듬어라: ${parsed.data.draft}` : ""} 본문만 출력한다.`;

  try {
    const { model, providerOptions } = utilityModel();
    const { text } = await generateTextWithUsage(
      {
        model,
        // 시스템 프롬프트가 대사 앞 화자 표시를 지시하므로, 사용자 입력 초안에는 쓰지 않게 한다.
        instructions: `${system}${context ? `\n\n${context}` : ""}\n\n# 보조 작업\n너는 지금 캐릭터가 아니라 ${persona.name}의 입력을 돕는 작가다. status 태그를 쓰지 않는다. 화자 표시(@이름@)도 쓰지 않는다.`,
        prompt: `${transcript}\n\n${instruction}`,
        temperature: 1,
        maxOutputTokens: 400,
        providerOptions,
      },
      { kind: "suggest", userId: current.id, roomId: room.id, characterId: character.id },
    );
    if (parsed.data.mode === "impersonate") return Response.json({ text: text.trim() });
    const match = text.match(/\[[\s\S]*\]/);
    const list = match ? (JSON.parse(match[0]) as unknown[]) : [];
    const suggestions = list.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 3);
    if (!suggestions.length) throw new Error("empty suggestions");
    return Response.json({ suggestions });
  } catch (err) {
    console.error("[suggest]", err);
    return Response.json({ error: "추천을 만들지 못했어요" }, { status: 502 });
  }
}

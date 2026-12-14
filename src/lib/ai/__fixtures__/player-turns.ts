import { buildSystemPrompt, contextPlacement, scenarioOpening, withFormatReminder, type PromptCharacter } from "../prompt";
import { replyTargetChars } from "../reply-budget";
import { chatSpeakers } from "@/lib/cast-format";
import { bubbleInlines, inlineText, segmentReply } from "@/lib/chat-segments";

// 실제 대화 기록을 사용하지 않는다. 마지막 열은 이용자의 입력 이후 가능한 상대 반응이다.
const scenes = [
  ["선택", "마지막 기차 표가 한 장 남았다.", "같이 남을래?", "문 앞에서 기다린다.", "천천히 생각해 볼래?"],
  ["선택", "서하가 계약서를 내민다.", "오늘 서명할까?", "펜을 바라본다.", "내일 정해도 돼."],
  ["선택", "닫힌 편지 한 통이 있다.", "내가 열어도 돼?", "봉투를 책상에 올려놓는다.", "허락할 때까지 기다릴게."],
  ["침묵", "두 사람이 복도에 서 있다.", "무슨 일이야?", "…", "여기 앉을래?"],
  ["침묵", "비가 창을 두드린다.", "들려?", "아무 대답도 하지 않는다.", "난 빗소리가 좋아."],
  ["침묵", "무대에 조명이 켜진다.", "준비됐어?", "가만히 서 있는다.", "천천히 해."],
  ["재인용", "두 사람이 역에 도착했다.", "어디서 만나지?", "“정문에서 보자.”", "그럼 몇 시에 볼까?"],
  ["재인용", "여행을 계획 중이다.", "뭘 탈까?", "“기차가 좋아.”", "시간표를 확인해 볼게."],
  ["재인용", "서점이 닫히기 직전이다.", "어디로 가?", "“집에 갈래.” *가방을 든다.*", "데려다줄까?"],
  ["여러 인물", "독자 민준과 동명이인인 민준 선배가 있다. 선배는 민 선배라고 부른다.", "둘 다 왔네.", "선배를 부른다.", "둘 중 누구지?"],
  ["여러 인물", "서하와 민 선배가 문 앞에 있다.", "누가 먼저 들어갈까?", "“선배부터요.”", "문 잡고 있을게."],
  ["여러 인물", "서하와 민 선배가 식당에서 메뉴를 고른다.", "결정했어?", "둘을 번갈아 본다.", "난 국수가 좋아."],
] as const satisfies readonly (readonly [string, string, string, string, string])[];

export const playerCases = scenes.flatMap(([group, situation, firstMessage, user, reply], i) =>
  [false, true].flatMap((storyMode) => [false, true].map((impersonation) => ({
    id: i + 1, group, situation, firstMessage, user, reply, storyMode, impersonation,
  }))),
);

type Case = Omit<(typeof playerCases)[number], "situation"> & { situation: string };
export type Version = "before01" | "01" | "07";

export function playerRequest(c: Case, model: string, version: Version) {
  const character: PromptCharacter = {
    name: "서하", systemTemplate: "default", description: "", systemPrompt: "서하는 차분한 친구다.",
    images: [], keywordBooks: [], details: {},
  };
  const persona = { name: "민준", description: "서하의 친구" };
  const scenario = { id: "start", title: "처음", situation: c.situation, firstMessage: c.firstMessage, date: "", location: "", playGuide: "", replySuggestions: [] };
  const replyChars = replyTargetChars(model, 1);
  const speakerMarkers = version !== "before01" && !c.storyMode;
  let instructions = buildSystemPrompt({ character, scenario, persona, adultLevel: null, replyChars, storyMode: c.storyMode, impersonation: c.impersonation });
  // 카드가 없는 합성 작품에서만 이전 두 버전의 차이를 재현한다. 제품 코드에는 이전 지시 분기를 두지 않는다.
  if (version !== "07" && !c.impersonation) {
    const extra = speakerMarkers ? "이미 입력한 말을 다시 대사로 쓰거나 표정·몸짓·짧은 맞장구도 지어내지 않는다. " : "";
    instructions = instructions.replace(/^- 이용자\(민준\)가 입력한 .*$/m, `- 민준의 대사·행동·생각을 대신 정하지 않는다. ${extra}민준의 반응을 기다리는 지점에서 응답을 끝낸다.`);
  }
  if (version === "before01") instructions = instructions.replace(/^- 큰따옴표 대사 앞에는 .*\n/m, "");
  const opening = scenarioOpening(scenario, { char: character.name, user: persona.name }, [], { mainSpeaker: character.name, speakerMarkers });
  const messages = withFormatReminder([{ role: "user", content: "(대화를 시작합니다)" }, { role: "assistant", content: opening }, { role: "user", content: c.user }], [], {
    placement: contextPlacement(model), replyChars, speakerMarkers, protectPlayerTurn: version === "07" && !c.impersonation,
  });
  return { instructions, messages };
}

export function playerBubbles(body: string, storyMode: boolean, includeCast = false) {
  if (storyMode) return [];
  const { speakers, resolveSpeaker } = chatSpeakers("서하", "민준", includeCast ? [{ id: "senior", name: "민준", aliases: ["민 선배"] }] : [], []);
  return (segmentReply(body, { speakers, source: "assistant" }) ?? []).flatMap((s) =>
    s.type === "dialogue" ? [{ name: s.speaker ? resolveSpeaker(s.speaker)?.name ?? "서하" : "미상", text: inlineText(bubbleInlines(s)) }] : []);
}

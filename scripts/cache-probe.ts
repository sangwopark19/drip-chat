import "./env";
import { generateText } from "ai";
import type { StartingScenario } from "../src/db/schema";
import {
  buildSystemPrompt,
  buildTurnContext,
  contextPlacement,
  scenarioOpening,
  withFormatReminder,
  type PromptTurn,
} from "../src/lib/ai/prompt";
import { isMockMode, languageModel, veniceOptions } from "../src/lib/ai/provider";
import { replyTargetChars } from "../src/lib/ai/reply-budget";
import { contextWindow } from "../src/lib/chat/context-window";

/**
 * 대화 프롬프트가 Venice 프롬프트 캐시를 다시 읽는지 실제 요청으로 확인한다 (DB를 쓰지 않는 합성 대화방).
 *   pnpm tsx --conditions=react-server scripts/cache-probe.ts [모델 ID]   기본 claude-haiku-5-5, 답변 16토큰
 * 블록 경계 턴 → 같은 블록의 다음 두 턴 순서로 보내고, 비교용으로 예전 방식(메시지 하나씩 미는 창)도 두 턴 보낸다.
 * 턴 문맥은 채팅 라우트처럼 모델별 위치(contextPlacement)에 붙인다.
 * haiku로 한 번 실행(요청 5회)하면 1센트 안팎, openai-gpt-6-sol은 약 10센트가 든다.
 */

const MODEL = process.argv[2] ?? "claude-haiku-5-5";
const LIMIT = 40;
/** 실행마다 달라 이전 실행이 남긴 캐시를 읽지 않게 한다 */
const RUN_ID = Date.now().toString(36);

const SENTENCES = [
  "창밖으로 빗줄기가 점점 굵어지고 있었다.",
  "서하는 찻잔을 내려놓고 조용히 웃었다.",
  "골목 끝 가로등이 깜박이며 젖은 보도를 비췄다.",
  "그는 대답 대신 우산을 조금 더 기울였다.",
  "멀리서 마지막 버스가 떠나는 소리가 들렸다.",
  "책장 사이로 오래된 종이 냄새가 번졌다.",
  "둘 사이에 잠깐 어색한 침묵이 흘렀다.",
  "카페 주인이 문 앞의 간판을 안으로 들였다.",
];
/** i번째 문단: 문장 풀을 돌려 가며 length자 안팎으로 만든다. */
const prose = (seed: number, length: number) => {
  let text = "";
  for (let k = 0; text.length < length; k++) text += `${SENTENCES[(seed + k) % SENTENCES.length]} `;
  return text.trim();
};

const character = {
  name: "서하",
  description: `{{user}}의 대학 동기이자 오래된 친구 (측정 ${RUN_ID})`,
  systemTemplate: "default",
  systemPrompt: Array.from({ length: 12 }, (_, i) => `- 설정 ${i + 1}: ${prose(i, 230)}`).join("\n"),
  details: { personality: "차분하고 다정하다", speechStyle: "반말, 짧은 문장" },
  images: [
    { id: "1", url: "/a.webp", emotion: "기본" },
    { id: "2", url: "/b.webp", emotion: "미소" },
    { id: "3", url: "/c.webp", emotion: "당황" },
  ],
  keywordBooks: [{ id: "k1", keywords: ["도서관"], content: "도서관 3층 열람실은 밤 10시에 문을 닫는다." }],
};
const scenario: StartingScenario = {
  id: "s1",
  title: "",
  situation: "비 오는 오후, 학교 앞 카페.",
  firstMessage: '"왔어? 비 많이 오지."',
  date: "3월 2일 오후",
  location: "카페",
  playGuide: "",
  replySuggestions: [],
};
const names = { user: "민준", char: "서하" };
const memoryBook = Array.from({ length: 10 }, (_, i) => `- ${prose(i + 3, 120)}`).join("\n");

/** 방의 i번째 메시지 (짝수는 사용자 약 80자, 홀수는 캐릭터 약 700자) */
const messageAt = (i: number): PromptTurn =>
  i % 2 === 0
    ? { role: "user", content: `${i % 6 === 0 ? "도서관에 들를까? " : ""}${prose(i, 80)} (${i})` }
    : { role: "assistant", content: `<status date="3월 2일" location="카페" emotion="기본"/>\n*${prose(i, 700)}* (${i})` };

/** 기록 total개인 방의 모델 입력 (buildChatContext와 같은 순서). legacy면 예전처럼 최근 LIMIT개를 하나씩 밀며 자른다. */
function request(total: number, legacy = false) {
  const history = Array.from({ length: total }, (_, i) => messageAt(i));
  const { start, messages } = legacy
    ? { start: Math.max(0, total - LIMIT), messages: history.slice(-LIMIT) }
    : contextWindow(history.slice(-(LIMIT + 2)), total, LIMIT);
  const turns: PromptTurn[] = messages.map((m) => ({ ...m }));
  if (start === 0) turns.unshift({ role: "assistant", content: scenarioOpening(scenario, names, character.images) });
  const system = buildSystemPrompt({ character, scenario, persona: { name: names.user, description: "" }, replyChars: replyTargetChars(MODEL, 1), adultLevel: null, memoryBook });
  const context = buildTurnContext({
    keywordBooks: character.keywordBooks,
    names,
    history: turns,
    memories: [`${total}번째 메시지 즈음 떠올린 기억: ${prose(total, 200)}`],
  });
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });
  return { start, system, messages: withFormatReminder(turns, character.images, { context, placement: contextPlacement(MODEL) }) };
}

type RawUsage = {
  prompt_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number; cache_creation_input_tokens?: number };
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

async function send(label: string, total: number, legacy = false) {
  const { start, system, messages } = request(total, legacy);
  const result = await generateText({
    model: languageModel(MODEL),
    instructions: system,
    messages,
    allowSystemInMessages: true,
    maxOutputTokens: 16,
    temperature: 0,
    providerOptions: veniceOptions({ model: { id: MODEL } }),
  });
  const usage = (result.usage.raw ?? {}) as RawUsage;
  const input = usage.prompt_tokens ?? 0;
  const read = usage.prompt_tokens_details?.cached_tokens ?? usage.cache_read_input_tokens ?? 0;
  const write = usage.prompt_tokens_details?.cache_creation_input_tokens ?? usage.cache_creation_input_tokens ?? 0;
  const share = (n: number) => `${input ? Math.round((n / input) * 100) : 0}%`;
  console.log(
    `${label.padEnd(26)} 기록 ${String(total).padStart(3)}개 창 ${start}~${total - 1}  입력 ${input}  읽기 ${read}(${share(read)})  쓰기 ${write}(${share(write)})  새 입력 ${input - read - write}  답변 ${JSON.stringify(result.text)}`,
  );
  return usage;
}

async function main() {
  if (isMockMode()) throw new Error("VENICE_API_KEY가 없어 실제 요청을 보낼 수 없습니다");
  console.log(`[cache-probe] ${MODEL}, 기억 범위 ${LIMIT}, 턴 문맥 위치 ${contextPlacement(MODEL)}`);
  // 기록 41개: 창이 처음 넘쳐 블록(20개)만큼 밀린 턴. 43·45개는 같은 블록이라 앞부분이 그대로다.
  await send("블록 경계(새로 씀)", 41);
  const steady = await send("같은 블록 1", 43);
  await send("같은 블록 2", 45);
  // 비교: 예전 방식은 매 턴 가장 오래된 메시지 2개가 밀려 시스템 프롬프트만 캐시에서 읽힌다.
  await send("예전 방식(준비)", 47, true);
  await send("예전 방식(다음 턴)", 49, true);
  console.log("[cache-probe] 같은 블록 원본 usage:", JSON.stringify(steady));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

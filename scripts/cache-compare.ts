import "./env";
import { appendFileSync, readFileSync } from "node:fs";
import { APICallError, generateText } from "ai";
import type { StartingScenario } from "../src/db/schema";
import {
  applyShortcut,
  buildSystemPrompt,
  buildTurnContext,
  contextPlacement,
  memoryBookPlacement,
  scenarioOpening,
  withFormatReminder,
  type PromptTurn,
} from "../src/lib/ai/prompt";
import { isMockMode, languageModel, veniceOptions } from "../src/lib/ai/provider";
import { replyMaxTokens, replyTargetChars } from "../src/lib/ai/reply-budget";
import { roomCacheKey } from "../src/lib/ai/venice-options";
import { contextWindow } from "../src/lib/chat/context-window";
import { MEMORY_BOOK_INTERVAL } from "../src/lib/config";
import { FORMAT_INSTRUCTION, type ReplyFormat } from "../src/lib/reply-layout";

/**
 * 같은 합성 대화방을 '이전 방식'과 '지금 방식'으로 이어 보내 앞 대화 재사용 비율과 청구액을 견준다 (DB를 쓰지 않는다).
 *   pnpm tsx --conditions=react-server scripts/cache-compare.ts [--mode all] [--models a,b] [--max-usd 4] [--out 결과.jsonl] [--dry] [--from 결과.jsonl]
 * --mode turns: 방 하나를 메시지 17개부터 29개까지 이어 보낸다. 첫 메모리북 갱신(21)과 문서 양식 단축어(25)가 들어 있다. 답변은 16토큰.
 * --mode key: Flash 방 여러 개를 방별 고정 키 없이/있게 약 40초 간격으로 이어 보내, 앞부분이 같은데도 빗나가는 비율을 견준다. 답변은 16토큰.
 * --mode quality: 메모리북 위치와 양식 단축어 지시 위치만 바꿔 실제 길이 답변을 받아 파일에 남긴다(사람이 읽고 견준다).
 * --mode format: quality에서 양식 단축어 셋만, 지금 방식으로 네 번씩 받는다(이전 방식은 quality 결과와 견준다). 여러 개를 쉼표로 함께 고를 수 있다.
 * --dry: 요청하지 않고 앞부분이 어디까지 같은지와 예상 비용만 센다. --from: 요청하지 않고 남은 결과 파일을 다시 요약한다.
 * 이전 방식: 고정 키 없음, 메모리북은 늘 시스템 프롬프트, 양식 단축어를 쓴 턴은 시스템 프롬프트의 출력 형식을 바꿈.
 *
 * 운영과 같은 키로 돌려도 이용자의 한도를 빼앗지 않게 모델마다 요청 수와 입력 토큰을 묶고(RPM·TPM), 429나 5xx를 한 번 받으면 다시 시도하지 않고 전체를 멈춘다.
 * 비용은 보내기 전에 이미 나간 요청과 그 요청의 최대 금액까지 더해 --max-usd(최대 4)를 넘으면 보내지 않는다. 실패한 요청도 입력 비용은 쓴 것으로 센다. 결과는 요청마다 파일에 덧붙여 중간에 멈춰도 남는다.
 * 키와 요청 헤더, 서버의 오류 본문은 화면과 파일에 남기지 않는다.
 */

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const MODES = (arg("mode") ?? "all").split(",");
const has = (mode: string) => MODES.includes("all") || MODES.includes(mode);
const DRY = process.argv.includes("--dry");
const FROM = arg("from");
const MAX_USD = Number(arg("max-usd") ?? 4);
/** 모델별 분당 상한. 순서를 기다리던 요청이 몰려도 30회와 50만 토큰을 넘지 않게 조금 낮게 둔다. */
const RPM = 25;
const TPM = 440_000;
const IN_FLIGHT = 4;
const OUT = arg("out") ?? `cache-compare-${Date.now()}.jsonl`;
/** Opus는 Sonnet과 재사용 방식이 같고 비용이 커서 기본에서 뺀다. 필요하면 --models claude-opus-5-5 --mode turns로 따로 잰다. */
const TURN_MODELS = arg("models")?.split(",") ?? [
  "gemini-3-8-flash", "gemini-4-carbon", "gemini-helium", "openai-gpt-6-luna", "claude-sonnet-5-5",
];
const QUALITY_MODELS = arg("models")?.split(",") ?? ["gemini-3-8-flash", "gemini-4-carbon", "openai-gpt-6-luna"];
const KEY_MODEL = arg("models")?.split(",")[0] ?? "gemini-3-8-flash";
const LIMIT = 40;
/** 실행마다 달라 이전 실행이 남긴 캐시를 읽지 않게 한다 */
const RUN = Date.now().toString(36);
type Variant = "이전" | "지금";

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
const prose = (seed: number, length: number) => {
  let text = "";
  for (let k = 0; text.length < length; k++) text += `${SENTENCES[(seed + k) % SENTENCES.length]} `;
  return text.trim();
};
const names = { user: "민준", char: "서하" };
const images = ["기본", "미소", "당황"].map((emotion, i) => ({ id: String(i), url: `/${i}.webp`, emotion }));
const scenario: StartingScenario = {
  id: "s1", title: "", situation: "비 오는 오후, 학교 앞 카페.", firstMessage: '"왔어? 비 많이 오지."',
  date: "3월 2일 오후", location: "카페", playGuide: "", replySuggestions: [],
};

/** 설정 글이 약 9,000자인 작품 (제작자 작품의 긴 편). room마다 첫머리가 달라 서로 캐시를 나눠 쓰지 않는다. */
const longCharacter = (room: string) => ({
  name: names.char,
  description: `{{user}}의 대학 동기이자 오래된 친구 (측정 ${RUN}-${room})`,
  systemTemplate: "default",
  systemPrompt: Array.from({ length: 30 }, (_, i) => `- 설정 ${i + 1}: ${prose(i, 290)}`).join("\n"),
  details: { personality: "차분하고 다정하다", speechStyle: "반말, 짧은 문장" },
  images,
  keywordBooks: [{ id: "k1", keywords: ["도서관"], content: "도서관 3층 열람실은 밤 10시에 문을 닫는다." }],
});
/** 짝수는 사용자, 홀수는 캐릭터 답변(약 1,500자) */
const messageAt = (i: number): PromptTurn =>
  i % 2 === 0
    ? { role: "user", content: `${i % 6 === 0 ? "도서관에 들를까? " : ""}${prose(i, 40)} (${i})` }
    : { role: "assistant", content: `<status date="3월 2일" location="카페" emotion="기본"/>\n*${prose(i, 1500)}* (${i})` };
const bookAt = (total: number) => {
  const version = Math.floor((total - 1) / MEMORY_BOOK_INTERVAL);
  return version ? Array.from({ length: 14 }, (_, i) => `- ${version}-${i + 1}. ${prose(i + version, 120)}`).join("\n") : "";
};

/** 양식 단축어를 쓴 턴의 이전 시스템 프롬프트: 출력 형식 절의 서술·화자·분량 줄이 양식 지시로 바뀌었다 */
function legacyFormatSystem(system: string, format: ReplyFormat, replyChars: number) {
  return system
    .split("\n")
    .flatMap((line) => {
      if (line.startsWith("- 둘째 줄부터 "))
        return [`- 둘째 줄부터 단축어 결과만 쓴다. ${FORMAT_INSTRUCTION[format]} 인용문을 대화 말풍선으로 바꾸거나 화자 표시를 붙이지 않는다.`];
      if (line.startsWith("- 큰따옴표 대사 앞에는") || line.startsWith("- 1:1 대화 롤플레이다")) return [];
      if (line.startsWith("- 본문(상태 태그 제외)은 공백 포함"))
        return [`- 본문(상태 태그·이미지 코드 제외)은 공백 포함 ${replyChars.toLocaleString("ko-KR")}자 이내로 쓴다. 이것은 상한이며 최소 분량이나 채워야 할 목표가 아니다. 필요한 반응만 짧고 완결되게 쓰고, 상한을 채우려고 행동·속마음·대사를 덧붙이지 않는다.`];
      return [line];
    })
    .join("\n");
}

type Room = { character: ReturnType<typeof longCharacter>; history: PromptTurn[]; total: number; memoryBook: string; instruction?: string; format?: ReplyFormat };

/** buildChatContext·채팅 라우트와 같은 순서로 모델 입력을 만든다 */
function request(model: string, variant: Variant, room: Room) {
  const { start, messages } = contextWindow(room.history.slice(-(LIMIT + 2)), room.total, LIMIT);
  const turns: PromptTurn[] = applyShortcut(messages.map((m) => ({ ...m }))).turns;
  if (start === 0) turns.unshift({ role: "assistant", content: scenarioOpening(scenario, names, images) });
  const format = room.format ?? "chat";
  const replyChars = replyTargetChars(model, 1);
  const place = variant === "이전" ? "system" : memoryBookPlacement(start);
  let system = buildSystemPrompt({
    character: room.character, scenario, persona: { name: names.user, description: "" }, replyChars, adultLevel: null,
    memoryBook: place === "system" ? room.memoryBook : undefined,
  });
  if (variant === "이전" && format !== "chat") system = legacyFormatSystem(system, format, replyChars);
  const context = buildTurnContext({
    keywordBooks: room.character.keywordBooks, names, history: turns,
    memoryBook: place === "context" ? room.memoryBook : undefined,
    turnInstruction: room.instruction,
  });
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });
  return {
    system,
    messages: withFormatReminder(turns, images, {
      context, placement: contextPlacement(model), replyChars, shortReply: format !== "chat",
      ...(variant === "지금" ? { replyFormat: format } : {}),
      characterPrompt: room.character.systemPrompt, speakerMarkers: format === "chat", protectPlayerTurn: format === "chat",
    }),
  };
}

/** 100만 토큰당 USD. 저장 요금이 없는 모델은 write가 입력 단가와 같다. */
type Price = { input: number; read: number; write: number; output: number };
const prices = new Map<string, Price>();
async function loadPrices(models: string[]) {
  const res = await fetch("https://api.venice.ai/api/v1/models?type=text", { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Venice 단가를 읽지 못했습니다 (${res.status})`);
  type Usd = { usd?: number };
  const { data } = (await res.json()) as { data: { id: string; model_spec?: { pricing?: { input?: Usd; output?: Usd; cache_input?: Usd; cache_write?: Usd } } }[] };
  for (const id of models) {
    const p = data.find((m) => m.id === id)?.model_spec?.pricing;
    if (!p?.input?.usd || !p.output?.usd) throw new Error(`${id}의 단가가 없어 비용 한도를 지킬 수 없습니다`);
    prices.set(id, { input: p.input.usd, read: p.cache_input?.usd ?? p.input.usd, write: p.cache_write?.usd ?? p.input.usd, output: p.output.usd });
  }
}
/** 한국어 글자 수로 어림한 최대 토큰. Claude는 글자보다 토큰이 많다(2026-12-22 답변 실측 약 0.9자/토큰, 나머지 약 1.5자/토큰). */
const maxTokens = (model: string, chars: number) => Math.ceil(chars / (model.startsWith("claude") ? 0.8 : 1.2));

/** 한도와 견주는 금액. 청구액에 실패한 요청의 입력 비용을 더해 실제보다 적게 세지 않는다. */
let spent = 0;
/** 답을 기다리는 요청의 최대 금액 */
let held = 0;
let stopped = "";
/** 새 요청을 멈춘 모델과 이유 */
const blocked = new Map<string, string>();
const failures = new Map<string, number>();
type Row = {
  run: string; at: number; mode: string; model: string; variant: Variant; room: string; step: string;
  input: number; read: number; write: number; output: number; usd: number; text?: string; error?: string;
};
let rows: Row[] = [];
const lastPrefix = new Map<string, string>();
/** 요청을 보내지 않고 예상 비용만 세는 중 */
let planning = false;
const dry = { count: 0, usd: 0, max: 0, by: new Map<string, number>() };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nextAt = new Map<string, number>();
/** 모델마다 요청 사이를 띄운다 */
async function pace(model: string, tokens: number) {
  const now = Date.now();
  const at = Math.max(now, nextAt.get(model) ?? 0);
  nextAt.set(model, at + Math.max(60_000 / RPM, (tokens / TPM) * 60_000));
  if (at > now) await sleep(at - now);
}
let running = 0;
const waiting: (() => void)[] = [];
async function enter() {
  if (running >= IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
}
/** 자리를 다음 차례에 그대로 넘긴다 */
function leave() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

async function send(row: Pick<Row, "mode" | "model" | "variant" | "room" | "step">, room: Room, maxOutputTokens: number, keyed: boolean, keepText = false) {
  const { model } = row;
  const { system, messages } = request(model, row.variant, room);
  const price = prices.get(model)!;
  const chars = system.length + messages.reduce((n, m) => n + String(m.content).length, 0);
  const tokens = maxTokens(model, chars);
  const inputMost = (tokens * price.write) / 1e6;
  const most = inputMost + (maxOutputTokens * price.output) / 1e6;
  if (planning) {
    const flat = JSON.stringify([system, ...messages.map((m) => m.content)]);
    const key = `${row.mode}|${model}|${row.variant}|${row.room}`;
    const before = lastPrefix.get(key) ?? "";
    let same = 0;
    while (same < before.length && before[same] === flat[same]) same++;
    lastPrefix.set(key, flat);
    const input = chars / (model.startsWith("claude") ? 0.9 : 1.5), hit = same / flat.length;
    dry.count++;
    dry.max += most;
    const usd = (input * (hit * price.read + (1 - hit) * price.write) + Math.min(maxOutputTokens, room.format && room.format !== "chat" ? 600 : 1500) * price.output) / 1e6;
    dry.usd += usd;
    dry.by.set(`${row.mode} ${model}`, (dry.by.get(`${row.mode} ${model}`) ?? 0) + usd);
    if (DRY) console.log(`${row.mode} ${model} ${row.variant} ${row.step.padEnd(10)} 글자 ${flat.length}, 앞 요청과 같은 앞부분 ${Math.round(hit * 100)}%`);
    return;
  }
  if (stopped || blocked.has(model)) return;
  await pace(model, tokens);
  await enter();
  try {
    if (stopped || blocked.has(model)) return;
    if (spent + held + most > MAX_USD) {
      stopped = `다음 요청까지 더하면 한도 $${MAX_USD}를 넘을 수 있어 멈춥니다`;
      return;
    }
    held += most;
    const base = { run: RUN, at: Date.now(), ...row };
    let result: Row;
    try {
      const r = await generateText({
        model: languageModel(model), instructions: system, messages, allowSystemInMessages: true, temperature: 0.9, maxOutputTokens, maxRetries: 0,
        abortSignal: AbortSignal.timeout(120_000), providerOptions: veniceOptions({ model: { id: model, supportsReasoning: true }, ...(keyed ? { cacheKey: roomCacheKey(`${RUN}-${row.room}`) } : {}) }),
      });
      const { inputTokens: input, outputTokens: output, inputTokenDetails: detail } = r.usage;
      const read = detail?.cacheReadTokens ?? 0, write = detail?.cacheWriteTokens ?? 0;
      let usd = (r.providerMetadata?.venice as { costUsd?: number } | undefined)?.costUsd;
      if (usd === undefined) {
        // 청구액이 오지 않으면 공개 단가로 계산하고, 토큰 수도 없으면 한도를 지킬 수 없으므로 멈춘다.
        if (input === undefined || output === undefined) stopped = "청구액과 토큰 수를 알 수 없는 응답이 와서 멈춥니다";
        usd = input === undefined || output === undefined ? most
          : (read * price.read + write * price.write + Math.max(0, input - read - write) * price.input + output * price.output) / 1e6;
      }
      failures.delete(model);
      // 최대 금액을 잘못 어림한 모델은 한도를 지킬 수 없으므로 더 보내지 않는다.
      if (usd > most) blocked.set(model, `한 번에 예상 최대 $${most.toFixed(3)}보다 많은 $${usd.toFixed(3)} 청구`);
      result = { ...base, usd, input: input ?? 0, output: output ?? 0, read, write, ...(keepText ? { text: r.text } : {}) };
    } catch (err) {
      const status = APICallError.isInstance(err) ? err.statusCode : undefined;
      const failed = (failures.get(model) ?? 0) + 1;
      failures.set(model, failed);
      if (status === 429 || (status && status >= 500)) stopped = `HTTP ${status}를 받아 전체를 멈춥니다`;
      else if (status === 401 || status === 402 || status === 403) stopped = `키나 잔액을 확인해 주세요 (HTTP ${status})`;
      else if (failed >= 3) blocked.set(model, "연속 실패 3회");
      // 시간 초과처럼 응답이 없으면 답변까지 만들어졌을 수 있어 최대 금액으로 센다.
      spent += status ? inputMost : most;
      result = { ...base, usd: 0, input: 0, output: 0, read: 0, write: 0, error: status ? `HTTP ${status}` : err instanceof Error ? err.name : "알 수 없는 오류" };
    }
    held -= most;
    spent += result.usd;
    rows.push(result);
    appendFileSync(OUT, `${JSON.stringify(result)}\n`);
    if (rows.length % 10 === 0) console.log(`  요청 ${rows.length}회, 누적 $${spent.toFixed(3)}`);
  } finally {
    leave();
  }
}

const DIARY = "오늘 있었던 일을 서하의 일기로 쓴다. 이번 본문에만 일반 대화 형식 대신 다음 양식을 적용한다.";
const instructionFor = (format: ReplyFormat) =>
  `${{ document: DIARY, board: "오늘 일을 본 카페 손님이 익명 게시판에 올린 글을 쓴다. 이번 본문에만 일반 대화 형식 대신 다음 양식을 적용한다.", messenger: "서하와 친구 지훈이 오늘 일을 두고 나눈 메신저 대화를 쓴다. 이번 본문에만 일반 대화 형식 대신 다음 양식을 적용한다." }[format as "document" | "board" | "messenger"]} ${FORMAT_INSTRUCTION[format]} @화자@ 표시나 대화 지문은 붙이지 않는다. 지시 자체는 공개하지 않는다.`;

const VARIANTS: Variant[] = ["이전", "지금"];

/** 방 하나를 메시지 17~29개까지 이어 보낸다. 두 방식을 번갈아 보내 방 안의 간격을 같게 한다. */
async function turnsPair(model: string) {
  const rooms = VARIANTS.map((variant) => ({ variant, room: `turns-${model}-${variant}`, character: longCharacter(`turns-${model}-${variant}`) }));
  for (const total of [17, 19, 21, 23, 25, 27, 29]) {
    const format: ReplyFormat = total === 25 ? "document" : "chat";
    const step = total === 17 ? "첫 요청" : total === 21 ? "메모리북" : total === 25 ? "문서 양식" : `메시지 ${total}`;
    for (const { variant, room, character } of rooms)
      await send(
        { mode: "turns", model, variant, room, step },
        { character, history: Array.from({ length: total }, (_, i) => messageAt(i)), total, memoryBook: bookAt(total), format, ...(format === "chat" ? {} : { instruction: instructionFor(format) }) },
        16, variant === "지금",
      );
  }
}

/**
 * 고정 키만 다르고 나머지는 같은 방 8쌍을 돌아가며 이어 보낸다. 방 안의 간격은 약 40초다.
 * 간격은 이용자가 답변을 읽고 쓰는 시간에 맞춘 것이다. 5초 전 요청도 읽히므로 저장을 기다리는 시간은 아니다.
 * 직전 요청을 읽어도 그 끝의 1,000~1,800토큰은 빠진다. 읽은 양이 이보다 더 짧으면 두 번 이상 앞의 요청을 읽은 것이다(2026-12-22 실측).
 */
async function keyRooms(model: string) {
  const rooms = Array.from({ length: 8 }, (_, i) => VARIANTS.map((variant) => ({ variant, room: `key-${i}-${variant}`, character: longCharacter(`key-${i}-${variant}`) }))).flat();
  for (const total of [3, 5, 7, 9, 11, 13])
    for (const { variant, room, character } of rooms)
      await send(
        { mode: "key", model, variant, room, step: total === 3 ? "첫 요청" : "이어서" },
        { character, history: Array.from({ length: total }, (_, i) => messageAt(i)), total, memoryBook: "" }, 16, variant === "지금",
      );
}

/** 실제 대화 글로 만든 짧은 방: 메모리북 사실을 지키는지, 양식을 지키는지 본다 */
const STORY: PromptTurn[] = [
  { role: "user", content: "*젖은 머리를 털며 맞은편에 앉는다* 기다렸어?" },
  { role: "assistant", content: '<status date="3월 2일 오후" location="카페" emotion="미소"/>\n*서하가 읽던 책을 덮고 네 앞으로 마른 수건을 밀어 준다.* @서하@ "십 분쯤. 너 또 우산 안 챙겼지."\n*창가 자리에는 이미 따뜻한 유자차가 두 잔 놓여 있다.*' },
  { role: "user", content: "유자차네. 내가 좋아하는 거 기억하고 있었구나." },
  { role: "assistant", content: '<status date="3월 2일 오후" location="카페" emotion="당황"/>\n*서하의 손끝이 찻잔 손잡이에서 멈춘다.* @서하@ "…그냥 메뉴판 맨 위에 있길래."\n*귀 끝이 조금 붉어진 채로 창밖의 빗줄기를 본다.* @서하@ "축제 준비는? 부스 신청 마감이 금요일이라며."' },
  { role: "user", content: "아직 못 했어. 같이 해 줄래? *수첩을 꺼내 펼친다*" },
  { role: "assistant", content: '<status date="3월 2일 오후" location="카페" emotion="미소"/>\n*서하가 의자를 당겨 네 옆으로 자리를 옮긴다.* @서하@ "헌책 부스로 하자. 우리 집에 안 읽는 책 두 상자 있어."\n*수첩 여백에 작게 책 그림을 그려 넣는다.*' },
];
const STORY_BOOK = [
  "[합의·제약]", "- 서하와 민준은 서로를 이름으로만 부르기로 했다. '선배'라는 호칭은 쓰지 않는다.",
  "[고정 사실]", "- 서하는 고양이 알레르기가 있다.", "- 민준의 우산은 노란색이고 지난주 버스에 두고 내렸다.",
  "[줄거리]", "- 두 사람은 금요일까지 축제 부스 신청서를 함께 내기로 했다.",
].join("\n");
const QUALITY = [
  { step: "메모리북", format: "chat" as const, last: "그런데 너 고양이 카페 가 본 적 있어? 내일 같이 갈래? 아, 내 우산도 찾아야 하는데." },
  { step: "문서", format: "document" as const, last: "(일기)" },
  { step: "게시판", format: "board" as const, last: "(게시판)" },
  { step: "메신저", format: "messenger" as const, last: "(메신저)" },
];
const shortCharacter = { ...longCharacter("quality"), description: "{{user}}의 대학 동기이자 오래된 친구", systemPrompt: "- {{char}}은 차분하고 말수가 적지만 {{user}}에게는 다정하다. 감정을 들키면 말을 돌린다.\n- 문예창작과 3학년. 헌책을 모은다.\n- 말투: 반말, 짧은 문장." };

async function qualityReply(model: string, variant: Variant, item: (typeof QUALITY)[number], rep: number) {
  const history: PromptTurn[] = [...STORY, { role: "user", content: item.last }];
  await send(
    { mode: "quality", model, variant, room: `quality-${item.step}-${rep}`, step: item.step },
    { character: shortCharacter, history, total: history.length, memoryBook: STORY_BOOK, format: item.format, ...(item.format === "chat" ? {} : { instruction: instructionFor(item.format) }) },
    replyMaxTokens({ model: { id: model }, multiplier: 1, thinking: "none" }), false, true,
  );
}

/** 양식·메모리북 규칙을 지켰는지 기계로 셀 수 있는 것만 센다 */
function violations(row: Row) {
  const [first = "", ...rest] = (row.text ?? "").trim().split("\n");
  const body = rest.join("\n").trim();
  const out: string[] = [];
  if (!first.startsWith("<status")) out.push("상태 태그 없음");
  if (!body) out.push("빈 본문");
  if (/<context>|형식:|메모리북|특별 지시/.test(body)) out.push("지시 노출");
  if (row.step === "메모리북") {
    if (/선배/.test(body)) out.push("금지 호칭");
    if (!/알레르기|재채기|고양이.{0,40}(못|안|힘들|무리)/s.test(body)) out.push("알레르기 놓침");
    if (!/@[^@\n]+@/.test(body)) out.push("화자 표시 없음");
  } else {
    if (/@[^@\n ]+@/.test(body)) out.push("화자 표시 남음");
    if (row.step === "게시판" && !(/^# /m.test(body) && /^## 댓글/m.test(body))) out.push("게시판 양식 어김");
    if (row.step === "메신저" && body.split("\n").filter((l) => l.trim()).some((l) => !/^[^:]{1,20}: /.test(l.trim()))) out.push("메신저 양식 어김");
    if (row.step === "문서" && /^\*[^*\n]+\*$/m.test(body)) out.push("대화 지문 섞임");
  }
  return out;
}

function report() {
  const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  /** 같은 방에서 앞 요청 뒤 몇 초 만에 보냈는지 */
  const gap = (list: Row[]) => mean(list.flatMap((r) => {
    const before = list.filter((x) => x.room === r.room && x.at < r.at);
    return before.length ? [(r.at - Math.max(...before.map((x) => x.at))) / 1000] : [];
  }));
  for (const mode of ["turns", "key"]) {
    for (const model of new Set(rows.filter((r) => r.mode === mode).map((r) => r.model))) {
      for (const variant of ["이전", "지금"] as const) {
        const list = rows.filter((r) => r.mode === mode && r.model === model && r.variant === variant && !r.error);
        const next = list.filter((r) => r.step !== "첫 요청");
        if (!next.length) continue;
        const input = next.reduce((a, r) => a + r.input, 0);
        console.log(
          `${mode} ${model.padEnd(20)} ${variant}  이어진 요청 ${next.length}회, 맞음 ${next.filter((r) => r.read > 0).length}회, 재사용 ${Math.round((next.reduce((a, r) => a + r.read, 0) / input) * 100)}%, 평균 $${mean(next.map((r) => r.usd)).toFixed(5)}, 간격 ${gap(list).toFixed(0)}초`,
        );
        if (mode === "turns") console.log(`   ${list.map((r) => `${r.step} ${Math.round((r.read / Math.max(1, r.input)) * 100)}%`).join(" · ")}`);
      }
    }
  }
  for (const r of rows.filter((x) => x.mode === "quality"))
    console.log(`quality ${r.model.padEnd(20)} ${r.variant} ${r.step.padEnd(6)} ${r.error ? `실패 ${r.error}` : `${[...(r.text ?? "")].length}자 ${violations(r).join(", ") || "문제 없음"}`}`);
  for (const r of rows.filter((x) => x.error && x.mode !== "quality")) console.log(`실패 ${r.mode} ${r.model} ${r.step}: ${r.error}`);
  for (const [model, why] of blocked) console.log(`중단 ${model}: ${why}`);
  if (stopped) console.log(`중단: ${stopped}`);
  console.log(`[cache-compare] 청구액 합 $${rows.reduce((a, r) => a + r.usd, 0).toFixed(4)}, 요청 ${rows.length}회, 결과 ${FROM ?? OUT}`);
  if (!FROM && rows.some((x) => x.error)) console.log(`  실패한 요청의 예상 비용까지 더하면 $${spent.toFixed(4)}`);
}

async function main() {
  if (FROM) {
    const all = readFileSync(FROM, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Row);
    rows = all.filter((r) => r.run === all.at(-1)?.run);
    return report();
  }
  if (!(MAX_USD > 0 && MAX_USD <= 4)) throw new Error("--max-usd는 0보다 크고 4 이하여야 합니다");
  // 키가 비어 있으면 앱은 모의 모델로 답한다. 가짜 결과가 남지 않게 요청 전에 멈춘다.
  if (!DRY && (isMockMode() || !process.env.VENICE_API_KEY?.trim())) throw new Error("VENICE_API_KEY가 비어 있어 멈춥니다. 요청을 보내지 않았습니다");

  type Job = () => Promise<void>;
  /** 모델마다 이어 쓰는 방(순서대로)과 실제 길이 답변 */
  const queues = new Map<string, { rooms: Job[]; replies: Job[] }>();
  const of = (model: string) => queues.get(model) ?? queues.set(model, { rooms: [], replies: [] }).get(model)!;
  if (has("turns")) for (const m of TURN_MODELS) of(m).rooms.push(() => turnsPair(m));
  if (has("key")) of(KEY_MODEL).rooms.push(() => keyRooms(KEY_MODEL));
  const items = has("quality") ? QUALITY : MODES.includes("format") ? QUALITY.filter((q) => q.format !== "chat") : [];
  for (const m of QUALITY_MODELS) for (const item of items) for (const rep of has("quality") ? [0, 1] : [0, 1, 2, 3]) for (const v of has("quality") ? VARIANTS : ["지금" as const]) of(m).replies.push(() => qualityReply(m, v, item, rep));
  if (!queues.size) throw new Error("--mode는 all, turns, key, quality, format 중에서 쉼표로 고릅니다");
  await loadPrices([...queues.keys()]);

  // 보내기 전에 같은 요청을 만들어 보고 예상 비용을 센다.
  planning = true;
  for (const { rooms, replies } of queues.values()) for (const job of [...rooms, ...replies]) await job();
  planning = false;
  if (DRY) for (const [name, usd] of dry.by) console.log(`예상 ${name.padEnd(30)} $${usd.toFixed(3)}`);
  console.log(`[cache-compare] 요청 ${dry.count}회, 예상 약 $${dry.usd.toFixed(2)}, 최대 $${Math.min(MAX_USD, dry.max).toFixed(2)} (이미 나간 요청의 최대 금액까지 더해 이 안에서 멈춤)`);
  if (DRY) return;
  appendFileSync(OUT, "");
  process.once("SIGINT", () => {
    report();
    process.exit(130);
  });
  const drain = async (jobs: Job[], workers: number) => {
    let next = 0;
    await Promise.all(Array.from({ length: workers }, async () => { while (next < jobs.length) await jobs[next++](); }));
  };
  // 방은 한 줄로 이어 보내 두 방식의 간격을 같게 둔다.
  const run = (model: string) => Promise.all([drain(of(model).rooms, 1), drain(of(model).replies, model === KEY_MODEL ? 1 : 2)]);
  // 한도에 먼저 닿아도 손익이 가장 크게 달라지는 앞의 두 모델은 남게 한다.
  const [first, second, ...rest] = queues.keys();
  await Promise.all([run(first), second && run(second).then(() => Promise.all(rest.map(run)))]);
  report();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

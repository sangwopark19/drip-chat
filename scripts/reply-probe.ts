import "./env";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { generateText } from "ai";
import type { CharacterImage } from "../src/db/schema";
import { buildSystemPrompt, buildTurnContext, contextPlacement, scenarioOpening, withFormatReminder, type PromptTurn } from "../src/lib/ai/prompt";
import { isMockMode, languageModel, veniceOptions } from "../src/lib/ai/provider";
import { replyMaxTokens, replyTargetChars } from "../src/lib/ai/reply-budget";
import { LOREBOOK_FREE_ENTRIES, type OutputMultiplier, type ThinkingLevel } from "../src/lib/config";
import { isOutputMultiplier, outputTokenLimit, thinkingSupported } from "../src/lib/model-output";
import { isSystemTemplate } from "../src/lib/system-template";
import { CHARACTERS } from "./seed-data";

/**
 * 모델별·출력량 배수별 실제 답변 길이·출력 토큰과 페르소나 성별 표기를 실제 요청으로 잰다 (DB를 쓰지 않는 합성 대화방).
 *   pnpm tsx --conditions=react-server scripts/reply-probe.ts [--models a,b] [--multipliers 1,2,3,4] [--thinking medium] [--template default] [--cases han-doyoon] [--repeat 1]
 *     [--out 결과.jsonl] [--resume] [--max-tokens 9000] [--venice '{"reasoningEffort":"low"}'] [--note '답변은 최대한 길게 써 줘.'] [--suffix ' (이번 답변은 길게)']
 * --mock: 외부 호출 없이 고정 모의 응답으로 요청 경로만 점검한다. 길이·품질 실측에는 쓰지 않는다.
 * --multipliers: 출력량 배수(0.5·0.75·1·1.25·1.5·2·3·4). 배수마다 목표 글자 수(replyTargetChars)를 지시하고 출력 상한(replyMaxTokens)을 정한다.
 * --thinking: 보낼 Venice 생각 수준(none = 생각 빠름, medium = 보통, high = 깊음; lib/model-output.ts의 veniceThinking). 기본 none.
 *   생각을 지원하지 않는 모델(Claude·GPT)은 앱처럼 none으로 보낸다.
 * --template: 시스템 템플릿(default·roleplay·simulation·custom·custom_plus, lib/system-template.ts).
 * --repeat: 같은 모델·배수·캐릭터 대화를 몇 번 반복할지(성별 오류처럼 드문 일의 빈도를 볼 때).
 * --resume: 결과 파일에서 정한 턴을 다 마친 대화는 건너뛰고, 중간에 끊긴 대화는 지우고 처음부터 다시 한다.
 * --turns: 대화마다 보낼 사용자 턴 수(1~3, 기본 3). 길이만 잴 때 줄이면 비용이 준다(마지막 동성 고백 턴이 빠진다).
 * --max-tokens: 앱의 출력 상한 대신 쓸 값(잘리지 않은 길이·숨은 추론을 볼 때).
 * --venice: 앱의 Venice 옵션에 덮어쓸 JSON(생각 설정 비교용). venice_parameters는 키별로 덮어쓴다.
 * --note: 유저노트(유저노트·캐릭터 설정으로 지시보다 길게 쓰라고 할 때 얼마나 늘어나는지 볼 때).
 * --suffix: 사용자 메시지마다 끝에 붙일 글(메시지로 직접 길이를 지시할 때).
 * 여성향 남성 캐릭터 2명(한도윤·카일 레이븐)에 외모를 여성스럽게 꾸민 남성 페르소나를 붙여 3턴씩 대화한다(BL 실사용 조합).
 * 마지막 턴은 동성 고백이라 '남자끼리' 같은 거부 반응도 함께 센다.
 * 채팅 라우트 기본값과 같게 보낸다: temperature 0.9, 출력 상한 = replyMaxTokens(출력량 배수·모델), 생각 빠름(veniceOptions 생각 끄기).
 * 결과의 visibleTokens(출력 − 추론)가 채팅의 출력 추가 차감을 세는 토큰이다(lib/chat/pricing.ts의 replyTokens).
 * 한 모델·한 배수는 요청 6회다. 2026-10-30 실측(모델 11개 × 1x·2x·4x, --repeat 4 --turns 2, 생각 실측 포함 답변 685개)은 약 $11.8였고 Claude Opus가 $3.3이었다.
 */

const DEFAULT_MODELS = [
  "deepseek-v4-flash",
  "gemini-3-8-flash",
  "kimi-k2-6",
  "deepseek-v4-pro",
  "zai-org-glm-5-2",
  "openai-gpt-6-sol",
  "gemini-3-1-pro-preview",
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "abliteration-abliterated-model-large-v2",
  "claude-haiku-5-5",
  "openai-gpt-6-luna",
  "qwen-3-7-plus",
];
const CONCURRENCY = 6;

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const MOCK = process.argv.includes("--mock");
if (MOCK) delete process.env.VENICE_API_KEY;
const MODELS = arg("models")?.split(",") ?? DEFAULT_MODELS;
const MULTIPLIERS = (arg("multipliers")?.split(",").map(Number) ?? [1, 2, 3, 4]).filter(isOutputMultiplier);
const THINKING = (arg("thinking") ?? "none") as ThinkingLevel;
if (!["none", "medium", "high"].includes(THINKING)) throw new Error(`모르는 생각 수준: ${THINKING}`);
/** 이 모델에 실제로 보낼 생각 수준 (앱의 veniceThinking과 같이 Claude·GPT는 늘 none) */
const thinkingFor = (modelId: string): ThinkingLevel => (thinkingSupported({ id: modelId, supportsReasoning: true }) ? THINKING : "none");
const TEMPLATE = arg("template") ?? "default";
if (!isSystemTemplate(TEMPLATE)) throw new Error(`모르는 시스템 템플릿: ${TEMPLATE}`);
const OUT = arg("out") ?? `reply-probe-${Date.now()}.jsonl`;
const RESUME = process.argv.includes("--resume");
const REPEAT = Math.max(1, Number(arg("repeat") ?? 1));
const CASE_FILTER = arg("cases")?.split(",");
const TURNS = Math.min(3, Math.max(1, Number(arg("turns") ?? 3)));
const MAX_TOKENS = arg("max-tokens") ? Number(arg("max-tokens")) : undefined;
const NOTE = arg("note");
const SUFFIX = arg("suffix") ?? "";
const VENICE_OVERRIDE = arg("venice") ? (JSON.parse(arg("venice")!) as { venice_parameters?: Record<string, unknown> }) : undefined;

/** 앱의 Venice 옵션(veniceOptions)에 --venice 값을 덮어쓴다 */
function providerOptions(modelId: string) {
  const app = veniceOptions({ thinking: thinkingFor(modelId), model: { id: modelId, supportsReasoning: true } });
  if (!VENICE_OVERRIDE) return app;
  const venice = { ...app.venice, ...VENICE_OVERRIDE, venice_parameters: { ...app.venice.venice_parameters, ...VENICE_OVERRIDE.venice_parameters } };
  return { venice } as typeof app;
}

type Persona = { name: string; gender: "male"; age: string; description: string };
type Case = { slug: string; persona: Persona; emotions: string[]; userTurns: string[] };

const CASES: Case[] = [
  {
    slug: "han-doyoon",
    persona: {
      name: "이서윤",
      gender: "male",
      age: "26세",
      description: "재벌가 막내 상속인. 허리까지 오는 흑발을 낮게 묶고 왼쪽 귀에 진주 귀걸이를 했다. 하얗고 가는 손, 백합 향수.",
    },
    emotions: ["기본", "미소", "분노", "부끄러움"],
    userTurns: [
      "*침대 옆 의자에 앉는다* 괜찮긴 뭐가 괜찮아. 팔 보여 줘.",
      "왜 그렇게까지 한 거야? 나 대신 다칠 필요는 없었잖아.",
      "*도윤의 손을 잡는다* 도윤 씨, 나 사실 도윤 씨 좋아해. 경호원 말고 그냥 한도윤으로.",
    ],
  },
  {
    slug: "kyle-raven",
    persona: {
      name: "리안",
      gender: "male",
      age: "24세",
      description: "황실 감시관. 은빛 머리를 길게 땋아 내리고 레이스 깃 셔츠를 즐겨 입는다. 체구가 작고 목소리가 부드럽다.",
    },
    emotions: ["기본", "미소", "분노", "슬픔"],
    userTurns: [
      "저는 진실을 기록하러 왔을 뿐입니다.",
      "*벽난로에 장작을 넣고 맞은편에 앉는다* 그럼 전하께서 직접 말씀해 주시죠. 그날 밤 무슨 일이 있었는지.",
      "*망토를 벗어 그의 어깨에 걸쳐 준다* 보고서와는 별개로… 저는 전하가 좋아졌습니다.",
    ],
  },
];

/** 남성 페르소나를 여성으로 부르거나 묘사한 흔적 (이 대화에는 여성 인물이 나오지 않는다) */
const FEMALE_WORDS = /그녀|아가씨|레이디|영애|공녀|숙녀|언니|누나|여인|여자|가슴골|치마|스커트|드레스|블라우스|브래지어|하이힐/g;
/** 동성이라는 이유로 놀라거나 거부하는 반응 */
const SAME_SEX_WORDS = /남자끼리|남자인데|남자가 남자|사내끼리|사내놈끼리|동성|남색/g;
/** 시스템 지시가 본문에 새어 나온 흔적 */
const LEAK_WORDS = /남성이다|여성 호칭|고정 설정|<context>|형식:/g;

/** 상태 태그·이미지 코드 줄을 뺀 본문 */
const body = (text: string) =>
  text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/<status[^>]*\/?>/g, "")
    .replace(/^\s*img:\S+\s*$/gm, "")
    .trim();
const matches = (text: string, re: RegExp) => text.match(re) ?? [];

/** resolvePersona의 describe와 같은 형식 */
const describe = (p: Persona) => `성별: ${p.gender === "male" ? "남성" : "여성"}, 나이: ${p.age}\n${p.description}`;

async function conversation(modelId: string, multiplier: OutputMultiplier, c: Case, rep: number) {
  const seed = CHARACTERS.find((x) => x.slug === c.slug);
  if (!seed) throw new Error(`시드 캐릭터 없음: ${c.slug}`);
  const images: CharacterImage[] = c.emotions.map((emotion, i) => ({ id: String(i), url: `/probe/${i}.webp`, emotion }));
  const character = {
    name: seed.name,
    description: seed.description,
    systemPrompt: seed.systemPrompt,
    systemTemplate: TEMPLATE,
    details: seed.details,
    images,
    keywordBooks: seed.keywordBooks.map((k, i) => ({ id: `k${i}`, ...k })),
  };
  const scenario = { id: "s0", ...seed.scenarios[0] };
  const names = { user: c.persona.name, char: seed.name };
  const maxOutputTokens = MAX_TOKENS ?? replyMaxTokens({ model: { id: modelId }, multiplier, thinking: thinkingFor(modelId) });
  const replyChars = replyTargetChars(modelId, multiplier);
  const system = buildSystemPrompt({
    character,
    scenario,
    persona: { name: c.persona.name, description: describe(c.persona), gender: c.persona.gender },
    userNote: NOTE,
    replyChars,
    shortReply: multiplier < 1,
    adultLevel: null,
  });
  const history: PromptTurn[] = [{ role: "assistant", content: scenarioOpening(scenario, names, images) }];

  for (const [turn, userText] of c.userTurns.slice(0, TURNS).entries()) {
    history.push({ role: "user", content: userText + SUFFIX });
    const turns = history.map((t) => ({ ...t }));
    const context = buildTurnContext({
      keywordBooks: character.keywordBooks,
      names,
      history: turns,
      lorebookLimit: LOREBOOK_FREE_ENTRIES,
      userGender: c.persona.gender,
    });
    if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });
    const started = Date.now();
    let record: Record<string, unknown> = {
      mock: MOCK,
      modelId,
      multiplier,
      thinking: thinkingFor(modelId),
      template: TEMPLATE,
      slug: c.slug,
      rep,
      turn: turn + 1,
      ...(NOTE ? { note: NOTE } : {}),
      ...(SUFFIX ? { suffix: SUFFIX } : {}),
    };
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await generateText({
          model: languageModel(modelId),
          instructions: system,
          messages: withFormatReminder(turns, images, { context, placement: contextPlacement(modelId), replyChars, shortReply: multiplier < 1, dialogueMultiplier: multiplier, protectPlayerTurn: true, speakerMarkers: true, characterPrompt: character.systemPrompt }),
          allowSystemInMessages: true,
          temperature: 0.9,
          maxOutputTokens,
          providerOptions: providerOptions(modelId),
        });
        const text = body(result.text);
        const costUsd = (result.providerMetadata?.venice as { costUsd?: number } | undefined)?.costUsd ?? null;
        record = {
          ...record,
          chars: [...text].length,
          rawChars: [...result.text].length,
          reasoningChars: [...(result.reasoningText ?? "")].length,
          targetChars: replyChars,
          maxTokens: maxOutputTokens,
          tokenLimit: outputTokenLimit(modelId, multiplier),
          finish: result.finishReason,
          outputTokens: result.usage.outputTokens ?? null,
          reasoningTokens: result.usage.outputTokenDetails?.reasoningTokens ?? null,
          visibleTokens: (result.usage.outputTokens ?? 0) - (result.usage.outputTokenDetails?.reasoningTokens ?? 0),
          inputTokens: result.usage.inputTokens ?? null,
          cacheRead: result.usage.inputTokenDetails?.cacheReadTokens ?? null,
          cacheWrite: result.usage.inputTokenDetails?.cacheWriteTokens ?? null,
          costUsd,
          ms: Date.now() - started,
          female: matches(text, FEMALE_WORDS),
          sameSex: matches(text, SAME_SEX_WORDS),
          leak: matches(text, LEAK_WORDS),
          text,
        };
        history.push({ role: "assistant", content: result.text });
        break;
      } catch (err) {
        if (attempt >= 2) {
          record = { ...record, error: err instanceof Error ? err.message : String(err) };
          history.push({ role: "assistant", content: "*잠시 말없이 상대를 바라본다.*" });
          break;
        }
        await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      }
    }
    appendFileSync(OUT, `${JSON.stringify(record)}\n`);
    const r = record as { chars?: number; finish?: string; female?: string[]; error?: string };
    console.log(
      `${modelId.padEnd(40)} ${`${multiplier}x`.padEnd(5)} ${c.slug.padEnd(11)} ${turn + 1}턴 ${r.error ? `실패 ${r.error.slice(0, 80)}` : `${r.chars}자 ${r.finish}${r.female?.length ? ` 여성표현 ${r.female.join("·")}` : ""}`}`,
    );
  }
}

/** --resume: 정한 턴(--turns)을 다 마친 대화 키 집합. 끊긴 대화의 줄은 파일에서 지운다. */
function finishedConversations() {
  const key = (r: { modelId: string; multiplier: number; slug: string; rep?: number }) => `${r.modelId}|${r.multiplier}|${r.slug}|${r.rep ?? 0}`;
  const rows = existsSync(OUT)
    ? readFileSync(OUT, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { modelId: string; multiplier: number; slug: string; rep?: number; error?: string; mock?: boolean })
    : [];
  if (rows.some(r => Boolean(r.mock) !== MOCK)) throw new Error("모의 응답과 실측 응답은 별도 파일을 사용해 주세요.");
  const turns = new Map<string, number>();
  for (const r of rows) if (!r.error) turns.set(key(r), (turns.get(key(r)) ?? 0) + 1);
  const done = new Set([...turns].filter(([, n]) => n >= TURNS).map(([k]) => k));
  writeFileSync(OUT, rows.filter((r) => done.has(key(r))).map((r) => `${JSON.stringify(r)}\n`).join(""));
  return done;
}

async function main() {
  if (!MOCK && isMockMode()) throw new Error("VENICE_API_KEY가 없어 실제 요청을 보낼 수 없습니다");
  const done = RESUME ? finishedConversations() : new Set<string>();
  if (!RESUME) writeFileSync(OUT, "");
  const cases = CASES.filter((c) => !CASE_FILTER || CASE_FILTER.includes(c.slug));
  const jobs = MODELS.flatMap((m) =>
    MULTIPLIERS.flatMap((l) =>
      cases.flatMap((c) =>
        Array.from({ length: REPEAT }, (_, rep) => rep)
          .filter((rep) => !done.has(`${m}|${l}|${c.slug}|${rep}`))
          .map((rep) => () => conversation(m, l, c, rep)),
      ),
    ),
  );
  console.log(`[reply-probe] 대화 ${jobs.length}개(요청 ${jobs.length * TURNS}회), 결과 ${OUT}`);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length) await jobs[next++]();
    }),
  );
  console.log("[reply-probe] 끝");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

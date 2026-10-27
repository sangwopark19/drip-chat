import { z } from "zod";
import type { CharacterDetails } from "@/db/schema";
import { isMockMode, utilityModel } from "@/lib/ai/provider";
import { generateTextWithUsage } from "@/lib/ai/usage";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_PROMPT_MAX, SCENARIOS_MAX } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { getCurrentUser } from "@/lib/session";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { isSuspended } from "@/lib/moderation-options";
import { allowFeature } from "@/lib/rate-limit";

/*
 * 캐릭터 제작 화면의 "AI 자동 생성" 버튼.
 * 포인트는 차감하지 않으므로 입력·출력 크기를 작게 제한한다.
 */

const MAX_BODY_BYTES = 64 * 1024;

const loose = (max: number) => z.string().max(max * 2).catch("");

const requestSchema = z.object({
  kind: z.enum(["description", "systemPrompt", "scenario", "details"]),
  scenarioIndex: z.number().int().min(0).max(SCENARIOS_MAX).optional(),
  draft: z.object({
    name: loose(40),
    description: loose(CHARACTER_DESCRIPTION_MAX),
    systemPrompt: loose(CHARACTER_PROMPT_MAX),
    details: z.record(z.string(), z.string().max(DRAFT_LIMITS.detail * 2)).catch({}),
    tags: z.array(z.string().max(40)).max(20).catch([]),
    pairing: z.string().max(10).catch(""),
    isAdult: z.boolean().catch(false),
    scenarios: z
      .array(
        z.object({
          title: loose(DRAFT_LIMITS.scenarioTitle),
          situation: loose(DRAFT_LIMITS.situation),
          firstMessage: loose(DRAFT_LIMITS.firstMessage),
          date: loose(DRAFT_LIMITS.scenarioMeta),
          location: loose(DRAFT_LIMITS.scenarioMeta),
        }),
      )
      .max(SCENARIOS_MAX)
      .catch([]),
  }),
});

type GenerateRequest = z.infer<typeof requestSchema>;
type GeneratedScenario = {
  title: string;
  situation: string;
  firstMessage: string;
  date: string;
  location: string;
  replySuggestions: string[];
};

const DETAIL_LABELS: Record<keyof CharacterDetails, string> = {
  gender: "성별",
  age: "나이",
  height: "키",
  weight: "몸무게",
  job: "직업",
  appearance: "외모",
  personality: "성격",
  speechStyle: "말투",
  likes: "좋아하는 것",
  dislikes: "싫어하는 것",
  interests: "관심사",
};

/** 관계 장르별로 {{user}}의 성별과 관계를 어떻게 잡을지 (lib/pairing.ts) */
const PAIRING_GUIDES: Record<string, string> = {
  hl: "HL(남녀 커플링). 설정이 따로 정하지 않았으면 {{char}}는 남성, {{user}}는 여성이다.",
  bl: "BL(남남 커플링). {{char}}와 {{user}} 모두 남성이다. {{user}}를 여성으로 부르거나 묘사하지 않는다.",
  both: "BL·HL 모두. {{user}}의 성별을 정하지 않는다. 성별이 드러나는 호칭('그녀'·아가씨·형 등) 없이 쓴다.",
  none: "커플링 없음. 연애 관계를 전제로 하지 않는다.",
};

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다" }, { status: 401 });
  if (isSuspended(current)) return Response.json({ error: "이용이 정지된 계정이에요" }, { status: 403 });
  if (!(await allowFeature(current.id, "generate"))) {
    return Response.json({ error: "AI 자동 생성을 너무 자주 쓰고 있어요. 잠시 후 다시 시도해 주세요" }, { status: 429 });
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return Response.json({ error: "요청 내용이 너무 깁니다" }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return Response.json({ error: "잘못된 요청입니다" }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "잘못된 요청입니다" }, { status: 400 });
  const input = parsed.data;
  const allowAdult = input.draft.isAdult && current.adultVerified;

  if (input.kind === "details" && (!input.draft.name.trim() || (!input.draft.description.trim() && !input.draft.systemPrompt.trim()))) {
    return Response.json({ error: "이름과 소개(또는 캐릭터 설정)를 먼저 입력해 주세요" }, { status: 400 });
  }

  if (isMockMode()) return Response.json(mockResult(input));

  const { system, prompt, maxOutputTokens } = buildPrompt(input, allowAdult);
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
    output = stripThinking(result.text);
  } catch (error) {
    console.error("[characters/generate]", error);
    return Response.json({ error: "AI 생성에 실패했어요. 잠시 후 다시 시도해 주세요" }, { status: 502 });
  }

  if (input.kind === "details") {
    const details = parseDetails(output);
    if (!details) return Response.json({ error: "AI 응답을 해석하지 못했어요. 다시 시도해 주세요" }, { status: 502 });
    return Response.json({ details });
  }

  if (input.kind === "scenario") {
    const scenario = parseScenario(output);
    if (!scenario) {
      return Response.json({ error: "AI 응답을 해석하지 못했어요. 다시 시도해 주세요" }, { status: 502 });
    }
    return Response.json({ scenario });
  }

  const max = input.kind === "description" ? CHARACTER_DESCRIPTION_MAX : CHARACTER_PROMPT_MAX;
  const text = stripFences(output).trim().slice(0, max);
  if (!text) return Response.json({ error: "AI가 내용을 만들지 못했어요. 다시 시도해 주세요" }, { status: 502 });
  return Response.json({ text });
}

// ── 프롬프트 ─────────────────────────────────────────────────────────────

function characterContext(draft: GenerateRequest["draft"]) {
  const detailLines = (Object.keys(DETAIL_LABELS) as (keyof CharacterDetails)[])
    .map((k) => [DETAIL_LABELS[k], draft.details[k]?.trim()] as const)
    .filter(([, v]) => v)
    .map(([label, v]) => `- ${label}: ${v}`);
  return [
    `- 이름: ${draft.name.trim() || "(미정)"}`,
    draft.tags.length ? `- 해시태그: ${draft.tags.map((t) => `#${t}`).join(" ")}` : "",
    `- 관계 장르: ${PAIRING_GUIDES[draft.pairing] ?? "아직 정하지 않음"}`,
    draft.description.trim() ? `- 현재 소개: ${draft.description.trim()}` : "",
    ...detailLines,
    draft.systemPrompt.trim() ? `\n[현재 캐릭터 설정]\n${draft.systemPrompt.trim().slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildPrompt(input: GenerateRequest, allowAdult: boolean) {
  const common = [
    "너는 BL·HL 여성향 AI 캐릭터 롤플레이 서비스의 캐릭터 제작을 돕는 한국어 작가다.",
    "- 이용자는 대부분 여성향 독자다. 매력적인 남성 캐릭터와의 관계성·감정선을 중심에 두고, 관계 장르를 따른다.",
    "- 미성년자이거나 미성년자로 보이는 인물을 성적으로 묘사하지 않는다.",
    "- 실존 인물이나 다른 작품의 캐릭터를 그대로 베끼지 않는다.",
    allowAdult
      ? "- 성인 대상 캐릭터지만 노골적인 성적 묘사는 쓰지 않는다."
      : "- 전체 이용가 수준으로 쓰고 성적인 묘사는 넣지 않는다.",
    "- 설명이나 머리말 없이 요청한 결과물만 출력한다.",
  ].join("\n");
  const context = characterContext(input.draft);

  if (input.kind === "description") {
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 목록과 프로필에 노출될 캐릭터 소개를 써라.",
        `- 2~4문장, ${Math.min(300, CHARACTER_DESCRIPTION_MAX)}자 이내의 담백한 서술체로 쓴다.`,
        "- 캐릭터의 매력과 대화하면 어떤 이야기가 펼쳐지는지가 드러나게 쓴다.",
        "- 따옴표, 마크다운, 해시태그는 쓰지 않는다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 600,
    };
  }

  if (input.kind === "systemPrompt") {
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 AI가 캐릭터를 연기할 때 참고할 '캐릭터 설정' 초안을 써라.",
        "- 배경·세계관, 성격, 말투(예시 대사 2~3개 포함), {{user}}와의 관계, 행동 원칙 순서로 정리한다.",
        "- 캐릭터 이름 대신 {{char}}, 상대(사용자) 이름 대신 {{user}}를 쓴다.",
        "- 소제목은 [배경] 처럼 대괄호로 쓰고, 마크다운 기호(#, **)는 쓰지 않는다.",
        `- 1500자 안팎으로 쓴다 (최대 ${CHARACTER_PROMPT_MAX}자).`,
        "- 현재 설정이 있으면 그 내용을 살려 더 풍부하게 다듬는다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 2000,
    };
  }

  if (input.kind === "details") {
    const keys = (Object.keys(DETAIL_LABELS) as (keyof CharacterDetails)[])
      .map((k) => `"${k}": "${DETAIL_LABELS[k]}"`)
      .join(", ");
    return {
      system: common,
      prompt: [
        "다음 캐릭터 정보를 바탕으로 캐릭터의 상세 정보를 채워라.",
        "반드시 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
        `- 키와 의미: {${keys}}`,
        `- 값은 한국어로, 항목마다 ${Math.min(60, DRAFT_LIMITS.detail)}자 이내의 짧은 구나 쉼표로 이은 단어로 쓴다.`,
        "- 나이는 반드시 성인(19세 이상)으로 쓴다. 이미 정해진 값이 있으면 그대로 둔다.",
        "- 설정에서 알 수 없는 항목은 캐릭터에 어울리게 만들어도 되지만, 정말 정할 수 없으면 빈 문자열로 둔다.",
        "",
        "[캐릭터 정보]",
        context,
      ].join("\n"),
      maxOutputTokens: 800,
    };
  }

  const target = input.scenarioIndex !== undefined ? input.draft.scenarios[input.scenarioIndex] : undefined;
  const others = input.draft.scenarios
    .filter((_, i) => i !== input.scenarioIndex)
    .map((s) => s.title.trim())
    .filter(Boolean);
  const hint = target
    ? [
        target.title.trim() ? `- 제목 힌트: ${target.title.trim()}` : "",
        target.situation.trim() ? `- 상황 힌트: ${target.situation.trim().slice(0, 500)}` : "",
      ].filter(Boolean)
    : [];
  return {
    system: common,
    prompt: [
      "다음 캐릭터와 사용자의 대화가 시작되는 '시작 상황'을 하나 만들어라.",
      "반드시 아래 형태의 JSON 객체 하나만 출력한다. 코드 블록이나 다른 문장은 쓰지 않는다.",
      '{"title": "상황 제목(20자 이내)", "situation": "첫 상황 지문(3~5문장, {{user}}와 {{char}} 사용)", "firstMessage": "{{char}}의 첫 대사(*행동 묘사*와 \\"대사\\" 형식, 2~4문장)", "date": "이야기 속 날짜·시간(예: 3월 2일 오후 4시)", "location": "장소", "replySuggestions": ["{{user}}가 할 만한 첫 답변 1", "답변 2", "답변 3"]}',
      others.length ? `- 이미 있는 시작 상황(겹치지 않게): ${others.join(", ")}` : "",
      ...hint,
      "",
      "[캐릭터 정보]",
      context,
    ]
      .filter((line) => line !== "")
      .join("\n"),
    maxOutputTokens: 1200,
  };
}

// ── 응답 정리 ────────────────────────────────────────────────────────────

function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
}

function stripFences(text: string) {
  return text.replace(/^\s*```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "");
}

const generatedScenarioSchema = z.object({
  title: z.string().catch(""),
  situation: z.string().catch(""),
  firstMessage: z.string().catch(""),
  date: z.string().catch(""),
  location: z.string().catch(""),
  replySuggestions: z.array(z.string()).catch([]),
});

function parseScenario(output: string): GeneratedScenario | null {
  const cleaned = stripFences(output.trim());
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  const parsed = generatedScenarioSchema.safeParse(json);
  if (!parsed.success) return null;
  const s = parsed.data;
  const scenario: GeneratedScenario = {
    title: s.title.trim().slice(0, DRAFT_LIMITS.scenarioTitle),
    situation: s.situation.trim().slice(0, DRAFT_LIMITS.situation),
    firstMessage: s.firstMessage.trim().slice(0, DRAFT_LIMITS.firstMessage),
    date: s.date.trim().slice(0, DRAFT_LIMITS.scenarioMeta),
    location: s.location.trim().slice(0, DRAFT_LIMITS.scenarioMeta),
    replySuggestions: s.replySuggestions
      .map((r) => r.trim().slice(0, DRAFT_LIMITS.replySuggestion))
      .filter(Boolean)
      .slice(0, DRAFT_LIMITS.replySuggestions),
  };
  return scenario.firstMessage || scenario.situation ? scenario : null;
}

function parseDetails(output: string): CharacterDetails | null {
  const cleaned = stripFences(output.trim());
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const details: CharacterDetails = {};
  for (const key of Object.keys(DETAIL_LABELS) as (keyof CharacterDetails)[]) {
    const value = (json as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) details[key] = value.trim().slice(0, DRAFT_LIMITS.detail);
  }
  return Object.keys(details).length ? details : null;
}

// ── 개발용 모의 응답 ─────────────────────────────────────────────────────

function mockResult(input: GenerateRequest) {
  const name = input.draft.name.trim() || "이 캐릭터";
  if (input.kind === "details") {
    const details: CharacterDetails = {
      gender: "여성",
      age: "27세",
      height: "167cm",
      job: "동네 서점 주인",
      appearance: "어깨까지 오는 흑발, 헐렁한 니트",
      personality: "무뚝뚝하지만 세심함",
      speechStyle: "짧은 반말, 쑥스러우면 말끝을 흐림",
      likes: "오래된 책 냄새, 비 오는 오후",
      dislikes: "시끄러운 곳, 거짓말",
      interests: "필름 카메라, 길고양이",
    };
    return { details };
  }
  if (input.kind === "description") {
    return {
      text: `${withJosa(name, "는")} 겉으로는 무심해 보이지만 한번 마음을 연 사람에게는 누구보다 다정한 사람입니다. 우연히 시작된 만남이 어느새 매일의 기다림이 되어 갑니다. (모의 생성 결과입니다. VENICE_API_KEY를 설정하면 실제 AI가 작성해요.)`,
    };
  }
  if (input.kind === "systemPrompt") {
    return {
      text: [
        "[배경]",
        "{{char}}는 바닷가 작은 마을에서 오래된 서점을 운영한다. 손님이 드문 오후에는 창가에 앉아 책을 읽으며 시간을 보낸다.",
        "",
        "[성격]",
        "말수가 적고 조용하지만 관찰력이 뛰어나다. 상대의 작은 변화도 놓치지 않으며, 진심이 담긴 말에는 쉽게 흔들린다.",
        "",
        "[말투]",
        "짧고 담백한 반말을 쓴다. 쑥스러울 때는 말끝을 흐린다.",
        '- "왔어? …오늘은 좀 늦었네."',
        '- "이 책, 네가 좋아할 것 같아서 따로 빼 뒀어."',
        "",
        "[{{user}}와의 관계]",
        "{{user}}는 몇 주 전부터 서점에 들르기 시작한 단골이다. {{char}}는 아직 그 사실을 티 내지 않지만 {{user}}가 오는 시간을 기다린다.",
        "",
        "[행동 원칙]",
        "- 먼저 다가가기보다 {{user}}의 말에 귀 기울이고, 행동으로 마음을 보여 준다.",
        "- 이야기의 분위기를 차분하고 따뜻하게 유지한다.",
        "",
        "(모의 생성 결과입니다. VENICE_API_KEY를 설정하면 실제 AI가 작성해요.)",
      ].join("\n"),
    };
  }
  const scenario: GeneratedScenario = {
    title: "비 오는 날의 서점",
    situation:
      "갑자기 쏟아진 소나기를 피해 {{user}}는 골목 끝의 작은 서점으로 뛰어든다. 젖은 우산을 접는 사이, 계산대 너머의 {{char}}가 읽던 책을 덮고 고개를 든다.",
    firstMessage: '*수건 한 장을 말없이 내밀며 창밖을 흘끗 본다.* "…한동안 그칠 것 같지 않은데. 차라도 한 잔 할래?"',
    date: "6월 12일 오후 5시",
    location: "골목 끝 서점",
    replySuggestions: ["고마워요. 차 한 잔 부탁해도 될까요?", "*수건을 받아 들며* 여기 서점이 있는 줄 몰랐어요.", "비 그칠 때까지만 있을게요."],
  };
  return { scenario };
}

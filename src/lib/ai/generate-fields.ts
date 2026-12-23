import { z } from "zod";
import {
  DETAIL_TAG_LABELS,
  DETAIL_TEXT_LABELS,
  GENERATE_KINDS,
  type GenerateDetails,
  type GenerateInput,
  type GenerateKind,
} from "@/lib/ai/character-generate";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX, SCENARIOS_MAX } from "@/lib/config";
import { GAME_LIMITS } from "@/lib/game";
import { withJosa } from "@/lib/josa";
import { pairingFromTaxonomy } from "@/lib/pairing";
import { DEFAULT_SYSTEM_TEMPLATE, isSystemTemplate } from "@/lib/system-template";
import { DRAFT_LIMITS } from "@/lib/validation/character";

const loose = (max: number) => z.string().max(max * 2).catch("");
const looseTags = (max: number) => z.array(z.string().max(max * 2)).max(40).catch([]);

export const generateRequest = z.object({
  kind: z.enum(GENERATE_KINDS),
  scenarioIndex: z.number().int().min(0).max(SCENARIOS_MAX - 1).optional(),
  draft: z.object({
    name: loose(CHARACTER_NAME_MAX),
    description: loose(CHARACTER_DESCRIPTION_MAX),
    systemTemplate: z.string().catch(DEFAULT_SYSTEM_TEMPLATE),
    game: z.object({ goal: z.string().max(GAME_LIMITS.goal), rules: z.string().max(GAME_LIMITS.rules) }).optional(),
    systemPrompt: loose(CHARACTER_PROMPT_MAX),
    details: z
      .object({
        info: loose(DRAFT_LIMITS.detailInfo).optional(),
        height: loose(DRAFT_LIMITS.detailShort).optional(),
        weight: loose(DRAFT_LIMITS.detailShort).optional(),
        jobs: looseTags(DRAFT_LIMITS.detailTag).optional(),
        interestTags: looseTags(DRAFT_LIMITS.detailTag).optional(),
        likeTags: looseTags(DRAFT_LIMITS.detailTag).optional(),
        dislikeTags: looseTags(DRAFT_LIMITS.detailTag).optional(),
        date: loose(DRAFT_LIMITS.detailShort).optional(),
        location: loose(DRAFT_LIMITS.detailShort).optional(),
      })
      .catch({}),
    categoryId: z.string().max(64).nullable().catch(null),
    tags: z.array(z.string().max(40)).max(20).catch([]),
    isAdult: z.boolean().catch(false),
    scenarios: z
      .array(
        z.object({
          title: loose(DRAFT_LIMITS.scenarioTitle),
          situation: loose(DRAFT_LIMITS.situation),
          firstMessage: loose(DRAFT_LIMITS.firstMessage),
          // 시작 설정마다 정한 시작 날짜·장소 (이전 화면은 보내지 않는다)
          date: loose(DRAFT_LIMITS.detailShort).optional(),
          location: loose(DRAFT_LIMITS.detailShort).optional(),
        }),
      )
      .max(SCENARIOS_MAX)
      .catch([]),
  }),
});

/** 웹과 앱에서 동일한 기본값, 관계 장르와 시나리오 번호를 쓴다. */
export function generateInput({ kind, scenarioIndex, draft: raws }: z.infer<typeof generateRequest>, category: string): GenerateInput {
  return {
    kind,
    scenarioIndex,
    draft: {
      ...raws,
      systemTemplate: isSystemTemplate(raws.systemTemplate) ? raws.systemTemplate : DEFAULT_SYSTEM_TEMPLATE,
      category,
      pairing: pairingFromTaxonomy(raws.categoryId, raws.tags),
    },
  };
}

export function parseGenerateAnswer(kind: GenerateKind, answer: string) {
  const output = stripThinking(answer);
  if (kind === "systemPrompt") {
    const systemPrompt = stripFences(output).trim().slice(0, CHARACTER_PROMPT_MAX);
    return systemPrompt ? { systemPrompt } : null;
  }
  const object = parseObject(output);
  if (!object) return null;
  if (kind === "profile") return parseProfile(object);
  if (kind === "details") {
    const details = parseDetails(object);
    return details ? { details } : null;
  }
  return parseScenario(object);
}

// ── 응답 정리 ────────────────────────────────────────────────────────────

function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
}

function stripFences(text: string) {
  return text.replace(/^\s*```[a-zA-Z]*\s*\n?/, "").replace(/\n?```\s*$/, "");
}

/** 응답에서 JSON 객체 하나를 꺼낸다 */
function parseObject(output: string): Record<string, unknown> | null {
  const cleaned = stripFences(output.trim());
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const json: unknown = JSON.parse(cleaned.slice(start, end + 1));
    return json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function parseProfile(json: Record<string, unknown>) {
  const name = text(json.name, CHARACTER_NAME_MAX);
  const description = text(json.description, CHARACTER_DESCRIPTION_MAX);
  return name && description ? { name, description } : null;
}

function parseDetails(json: Record<string, unknown>): GenerateDetails | null {
  const details: GenerateDetails = {};
  for (const key of Object.keys(DETAIL_TEXT_LABELS) as (keyof typeof DETAIL_TEXT_LABELS)[]) {
    if (key === "info") continue;
    const value = text(json[key], DRAFT_LIMITS.detailShort);
    if (value) details[key] = value;
  }
  for (const key of Object.keys(DETAIL_TAG_LABELS) as (keyof typeof DETAIL_TAG_LABELS)[]) {
    const raw = json[key];
    const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,，]/) : [])
      .map((v) => text(v, DRAFT_LIMITS.detailTag))
      .filter(Boolean);
    const unique = [...new Set(list)].slice(0, DRAFT_LIMITS.detailTags);
    if (unique.length) details[key] = unique;
  }
  return Object.keys(details).length ? details : null;
}

function parseScenario(json: Record<string, unknown>) {
  const situation = typeof json.situation === "string" ? json.situation.trim() : "";
  const firstMessage = typeof json.firstMessage === "string" ? json.firstMessage.trim() : "";
  return situation && firstMessage ? { situation, firstMessage } : null;
}

// ── 개발용 모의 응답 ─────────────────────────────────────────────────────

const MOCK_NOTE = "(모의 생성 결과입니다.)";

export function mockGenerate(input: GenerateInput) {
  const name = input.draft.name.trim() || "서윤재";
  if (input.kind === "profile") {
    return {
      name: "골목 서점 주인 서윤재",
      description: `무심한 얼굴로 책장을 정리하지만 단골의 취향은 하나도 잊지 않는 서점 주인. 소나기를 피해 들어온 {{user}}에게 말없이 수건을 건넨 날부터, 그의 하루에는 기다리는 시간이 생겼다. ${MOCK_NOTE}`,
    };
  }
  if (input.kind === "details") {
    const details: GenerateDetails = {
      height: "184cm",
      weight: "보통",
      jobs: ["📚 서점 주인"],
      interestTags: ["📷 필름 카메라", "🐈 길고양이"],
      likeTags: ["☕ 블랙커피", "🌧️ 비 오는 오후"],
      dislikeTags: ["📢 시끄러운 곳", "🤥 거짓말"],
      date: "6월 12일 오후 5시",
      location: "골목 끝 서점",
    };
    return { details };
  }
  if (input.kind === "systemPrompt") {
    const lines =
      input.draft.systemTemplate === "simulation"
        ? [
            "## 이름",
            name,
            "",
            "## 세계",
            "비가 자주 내리는 바닷가 소도시. 골목마다 오래된 가게가 남아 있고, 마을 사람들은 서로의 사정을 조금씩 알고 지낸다.",
            "",
            "## 이야기",
            `소나기를 피해 골목 끝 서점에 들어온 {{user}}는 ${withJosa(name, "와")} 마주친다. 서점이 곧 문을 닫는다는 소문이 돌고, {{user}}는 서점을 지키는 일에 휘말린다.`,
            "",
            "## 등장인물",
            `- ${name} (31세·남성·서점 주인): 무뚝뚝하지만 세심하다. {{user}}를 처음 본 날부터 신경 쓴다.`,
            "- 한별 (27세·여성·옆 카페 사장): 수다스럽고 눈치가 빠르다. 두 사람 사이를 몰래 응원한다.",
          ]
        : [
            `# 캐릭터 시트: ${name}`,
            "## 기본 정보",
            `- 이름: ${name}`,
            "- 나이: 31세",
            "- 성별: 남성",
            "- 직업: 골목 서점 주인",
            "- 외모: 흐트러진 흑발, 헐렁한 니트, 책장을 넘기는 긴 손가락",
            "## 성격",
            '말수가 적고 무뚝뚝하지만 관찰력이 뛰어나다. 쑥스러우면 말끝을 흐린다. 예: "…왔어? 오늘은 좀 늦었네."',
            "## 배경",
            "할아버지에게 물려받은 서점을 혼자 지키고 있다. 도시의 출판사를 그만두고 돌아온 이유는 아무에게도 말하지 않았다.",
            "## 현재 상황",
            "{{user}}는 몇 주 전부터 서점에 들르는 단골이다. 그는 아직 티 내지 않지만 {{user}}가 오는 시간을 기다린다.",
            "## 주요 갈등",
            "재개발로 서점이 문을 닫을지도 모른다. 떠나야 할지 남아야 할지 정하지 못했다.",
            "## 목표",
            "서점을 지키고, {{user}}에게 솔직해지는 것.",
          ];
    return { systemPrompt: [...lines, "", MOCK_NOTE].join("\n") };
  }
  return {
    situation: `갑자기 쏟아진 소나기를 피해 {{user}}는 골목 끝의 작은 서점으로 뛰어든다. 젖은 우산을 접는 사이, 계산대 너머의 ${withJosa(name, "가")} 읽던 책을 덮고 고개를 든다. ${MOCK_NOTE}`,
    firstMessage: '*수건 한 장을 말없이 내밀며 창밖을 흘끗 본다.* "…한동안 그칠 것 같지 않은데. 차라도 한 잔 할래?"',
  };
}

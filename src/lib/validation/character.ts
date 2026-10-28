import { nanoid } from "nanoid";
import { z } from "zod";
import type { Character } from "@/db/schema";
import {
  CHARACTER_DESCRIPTION_MAX,
  CHARACTER_IMAGES_MAX,
  CHARACTER_NAME_MAX,
  CHARACTER_PROMPT_MAX,
  CHARACTER_TAGS_MAX,
  KEYWORD_BOOKS_MAX,
  LOREBOOK_MAX_LIMIT,
  OUTPUT_LEVELS,
  SCENARIOS_MAX,
  THINKING_LEVELS,
} from "@/lib/config";
import { IMAGE_CODE_MAX, IMAGE_CODE_RE } from "@/lib/chat-markdown";
import { isPairing, PAIRINGS } from "@/lib/pairing";
import { isSeedImagePath } from "@/lib/seed-images";
import { isValidVoice } from "@/lib/voices";

/*
 * 캐릭터 제작 화면의 초안 스키마. 클라이언트(저장 전 검사·탭 이동)와
 * 서버 액션(최종 검증)이 같은 규칙을 쓴다.
 */

/**
 * 제작 단계 순서. AI 자동 생성·이미지 프롬프트가 캐릭터 설정을 읽으므로 설정을 먼저 받고,
 * 공개용 프로필(대표 이미지·소개)은 그 뒤에 둔다. 필수 단계(설정·프로필·시작 상황)를 선택 단계보다 앞에 둔다.
 * 2026-10-28 테스터 피드백: 프로필을 먼저 쓰고 나서 같은 정보를 설정에 다시 적어야 했다.
 */
export const EDITOR_TABS = ["settings", "profile", "scenarios", "assets", "lorebook", "publish"] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

export const EDITOR_TAB_LABELS: Record<EditorTab, string> = {
  settings: "캐릭터 설정",
  profile: "프로필",
  scenarios: "시작 상황",
  assets: "캐릭터 에셋",
  lorebook: "로어북",
  publish: "기타 설정 및 등록",
};

export function isEditorTab(value: unknown): value is EditorTab {
  return typeof value === "string" && (EDITOR_TABS as readonly string[]).includes(value);
}

/**
 * 등록된 성인 캐릭터는 제작자가 전체 이용가로 되돌릴 수 없다(운영자만 바꿀 수 있다).
 * 운영자가 성인으로 지정한 캐릭터도 같다. 등록 전 초안은 자유롭게 바꿀 수 있다.
 */
export function isAdultLocked(saved: { isAdult: boolean; status: string } | undefined, role: string) {
  return Boolean(saved?.isAdult && saved.status === "published" && role !== "admin");
}

/** 화면 입력 제한값 (config.ts에 없는 세부 항목) */
export const DRAFT_LIMITS = {
  detail: 200,
  emotion: 20,
  scenarioTitle: 40,
  situation: 2000,
  firstMessage: 2000,
  scenarioMeta: 50,
  playGuide: 1000,
  replySuggestion: 200,
  replySuggestions: 3,
  lorebookKeywords: 10,
  lorebookKeyword: 30,
  lorebookContent: 1000,
  lorebookTitle: 20,
  tag: 20,
  tagRequestName: 20,
  tagRequestReason: 200,
  creatorComment: 1000,
  systemPromptMinForPublish: 20,
} as const;

export const VISIBILITIES = ["public", "private", "link"] as const;
/** 초안의 관계 장르. ''는 아직 고르지 않은 상태 */
const DRAFT_PAIRINGS = ["", ...PAIRINGS] as const;

const tooLong = (label: string, max: number) => `${label}: 최대 ${max.toLocaleString()}자까지 입력할 수 있어요`;
const text = (label: string, max: number) => z.string().trim().max(max, tooLong(label, max));

/**
 * 업로드 API가 돌려주는 주소(로컬 /files/ 또는 S3 공개 URL)와 시드 캐릭터의 정적 이미지(/seed/)만 허용한다.
 * 실제로 쓸 수 있는 이미지인지(소유권)는 서버의 checkImageUrls가 따로 확인한다.
 */
const imageUrl = z
  .string()
  .trim()
  .max(1000, "이미지 주소가 너무 깁니다")
  .refine(
    (url) => url.startsWith("/files/") || url.startsWith("https://") || isSeedImagePath(url),
    "허용되지 않는 이미지 주소입니다",
  );

const idSchema = z.string().trim().min(1).max(64);

/** 해시태그 정규화: 앞의 #과 공백을 정리하고 길이를 자른다. */
export function normalizeTag(raw: string) {
  return raw
    .replace(/^[#＃\s]+/, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, DRAFT_LIMITS.tag);
}

function uniqueNonEmpty(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

const detailsSchema = z.object({
  gender: text("성별", DRAFT_LIMITS.detail).optional(),
  age: text("나이", DRAFT_LIMITS.detail).optional(),
  height: text("키", DRAFT_LIMITS.detail).optional(),
  weight: text("몸무게", DRAFT_LIMITS.detail).optional(),
  job: text("직업", DRAFT_LIMITS.detail).optional(),
  appearance: text("외모", DRAFT_LIMITS.detail).optional(),
  personality: text("성격", DRAFT_LIMITS.detail).optional(),
  speechStyle: text("말투", DRAFT_LIMITS.detail).optional(),
  likes: text("좋아하는 것", DRAFT_LIMITS.detail).optional(),
  dislikes: text("싫어하는 것", DRAFT_LIMITS.detail).optional(),
  interests: text("관심사", DRAFT_LIMITS.detail).optional(),
});

const imageSchema = z.object({
  id: idSchema,
  url: imageUrl,
  emotion: z
    .string()
    .trim()
    .min(1, "이미지의 감정 라벨을 입력하세요")
    .max(DRAFT_LIMITS.emotion, tooLong("감정 라벨", DRAFT_LIMITS.emotion)),
  /** 비공개 에셋 (대화 중 등장하면 그 방에서 해금) */
  hidden: z.boolean().optional(),
  /** 이미지 코드 (답변 본문의 img:코드). 빈 값은 저장하지 않는다. */
  code: z
    .string()
    .trim()
    .max(IMAGE_CODE_MAX, tooLong("이미지 코드", IMAGE_CODE_MAX))
    .refine((code) => !code || IMAGE_CODE_RE.test(code), "이미지 코드는 글자·숫자·_·- 만 쓸 수 있어요")
    .optional(),
});

/** 이미지 코드는 캐릭터 안에서 겹치면 안 된다 (대소문자 무시). */
const imagesSchema = z
  .array(imageSchema)
  .max(CHARACTER_IMAGES_MAX, `이미지는 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어요`)
  .superRefine((images, ctx) => {
    const seen = new Set<string>();
    images.forEach((image, index) => {
      const key = image.code?.toLowerCase();
      if (!key) return;
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: [index, "code"], message: `이미지 코드 '${image.code}'가 겹쳐요` });
      seen.add(key);
    });
  });

const scenarioSchema = z.object({
  id: idSchema,
  title: text("제목", DRAFT_LIMITS.scenarioTitle),
  situation: text("첫 상황", DRAFT_LIMITS.situation),
  firstMessage: text("첫 대사", DRAFT_LIMITS.firstMessage),
  date: text("날짜", DRAFT_LIMITS.scenarioMeta),
  location: text("장소", DRAFT_LIMITS.scenarioMeta),
  playGuide: text("플레이 가이드", DRAFT_LIMITS.playGuide),
  replySuggestions: z
    .array(text("추천 답변", DRAFT_LIMITS.replySuggestion))
    .max(DRAFT_LIMITS.replySuggestions, `추천 답변은 ${DRAFT_LIMITS.replySuggestions}개까지 등록할 수 있어요`)
    .transform(uniqueNonEmpty),
});

const keywordBookSchema = z.object({
  id: idSchema,
  /** 관리용 제목 (AI에는 보내지 않는다) */
  title: text("항목 제목", DRAFT_LIMITS.lorebookTitle).default(""),
  keywords: z
    .array(text("키워드", DRAFT_LIMITS.lorebookKeyword))
    .max(DRAFT_LIMITS.lorebookKeywords, `키워드는 항목당 ${DRAFT_LIMITS.lorebookKeywords}개까지 등록할 수 있어요`)
    .transform(uniqueNonEmpty),
  content: text("내용", DRAFT_LIMITS.lorebookContent),
});

const THINKING_VALUES = THINKING_LEVELS.map((t) => t.value) as [string, ...string[]];

/** 제작자 권장 대화 설정. 지정한 값은 사용자가 바꿀 수 없다 */
const chatSettingsSchema = z
  .object({
    outputLevel: z.number().int().min(1).max(OUTPUT_LEVELS.length).optional(),
    thinkingLevel: z.enum(THINKING_VALUES).optional(),
    storyMode: z.boolean().optional(),
    lorebookMax: z.number().int().min(1).max(LOREBOOK_MAX_LIMIT).optional(),
  })
  .default({});

const voiceSchema = z
  .object({ model: z.string().trim().max(64), voice: z.string().trim().max(64) })
  .refine((v) => isValidVoice(v.model, v.voice), "선택할 수 없는 음성이에요")
  .nullable()
  .default(null);

export const characterDraftSchema = z.object({
  name: text("이름", CHARACTER_NAME_MAX),
  description: text("캐릭터 소개", CHARACTER_DESCRIPTION_MAX),
  systemPrompt: text("캐릭터 설정", CHARACTER_PROMPT_MAX),
  details: detailsSchema,
  images: imagesSchema,
  scenarios: z.array(scenarioSchema).max(SCENARIOS_MAX, `시작 상황은 ${SCENARIOS_MAX}개까지 만들 수 있어요`),
  keywordBooks: z
    .array(keywordBookSchema)
    .max(KEYWORD_BOOKS_MAX, `로어북은 ${KEYWORD_BOOKS_MAX}개까지 만들 수 있어요`),
  creatorComment: text("제작자 코멘트", DRAFT_LIMITS.creatorComment),
  categoryId: z.string().trim().max(64).nullable(),
  tags: z
    .array(z.string().max(100))
    .max(CHARACTER_TAGS_MAX, `해시태그는 ${CHARACTER_TAGS_MAX}개까지 등록할 수 있어요`)
    .transform((tags) => uniqueNonEmpty(tags.map(normalizeTag))),
  /** 관계 장르. ''는 아직 고르지 않은 초안(등록할 때 골라야 한다) */
  pairing: z.enum(DRAFT_PAIRINGS, "관계 장르를 선택하세요"),
  visibility: z.enum(VISIBILITIES, "공개 범위를 선택하세요"),
  isAdult: z.boolean(),
  recommendedModel: z.string().trim().max(100).nullable(),
  chatSettings: chatSettingsSchema,
  voice: voiceSchema,
  /** 드립 온리 (단독 공개) */
  isExclusive: z.boolean().default(false),
  /** 비상업(2차 창작): 보너스 드립·무료 모델로만 대화 */
  nonCommercial: z.boolean().default(false),
});

export type CharacterDraft = z.infer<typeof characterDraftSchema>;
export type DraftScenario = CharacterDraft["scenarios"][number];
export type DraftImage = CharacterDraft["images"][number];
export type DraftKeywordBook = CharacterDraft["keywordBooks"][number];
export type DraftChatSettings = CharacterDraft["chatSettings"];

export type DraftProblem = {
  tab: EditorTab;
  message: string;
  /** 시작 상황·로어북·이미지처럼 목록 항목에서 난 문제의 위치 */
  index?: number;
};

/** zod 이슈 경로로 해당 입력이 있는 탭을 찾는다. */
export function tabForPath(path: readonly PropertyKey[]): EditorTab {
  const [head, index] = path;
  switch (head) {
    case "description":
      return "profile";
    case "images":
      return index === 0 ? "profile" : "assets";
    case "name":
    case "pairing":
    case "systemPrompt":
    case "details":
      return "settings";
    case "scenarios":
      return "scenarios";
    case "keywordBooks":
      return "lorebook";
    case "chatSettings":
      return index === "lorebookMax" ? "lorebook" : "publish";
    default:
      return "publish";
  }
}

const LIST_LABELS: Partial<Record<PropertyKey, string>> = {
  scenarios: "시작 상황",
  keywordBooks: "로어북",
  images: "이미지",
};

function problemFromIssue(issue: z.ZodError["issues"][number]): DraftProblem {
  const [head, index] = issue.path;
  const listLabel = LIST_LABELS[head as PropertyKey];
  if (listLabel && typeof index === "number") {
    return { tab: tabForPath(issue.path), index, message: `${listLabel} ${index + 1}: ${issue.message}` };
  }
  return { tab: tabForPath(issue.path), message: issue.message };
}

/** 상세 정보(성별·나이·외모…)를 하나라도 채웠는지 */
export function hasAnyDetail(details: Partial<Record<string, string>>) {
  return Object.values(details).some((v) => Boolean(v?.trim()));
}

/**
 * 채팅 테스트를 시작할 수 있는지. 이름과 캐릭터 설정(또는 상세 정보)만 있으면 된다.
 * 시작 상황의 첫 대사가 없으면 사용자가 먼저 말을 걸어 시작한다.
 */
export function canPreview(draft: Pick<CharacterDraft, "name" | "systemPrompt" | "details">) {
  return Boolean(draft.name.trim() && (draft.systemPrompt.trim() || hasAnyDetail(draft.details)));
}

/** 등록(공개) 전에 꼭 채워야 하는 항목. 첫 항목으로 이동하므로 탭 순서대로 둔다. */
export function publishRequirements(draft: CharacterDraft): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (!draft.name.trim()) problems.push({ tab: "settings", message: "캐릭터 이름을 입력하세요" });
  if (!draft.pairing) problems.push({ tab: "settings", message: "관계 장르(HL·BL)를 선택하세요" });
  if (draft.systemPrompt.trim().length < DRAFT_LIMITS.systemPromptMinForPublish) {
    problems.push({
      tab: "settings",
      message: `캐릭터 설정을 ${DRAFT_LIMITS.systemPromptMinForPublish}자 이상 입력하세요`,
    });
  }
  if (draft.images.length === 0) problems.push({ tab: "profile", message: "대표 이미지를 등록하세요" });
  if (!draft.description.trim()) problems.push({ tab: "profile", message: "캐릭터 소개를 입력하세요" });
  if (!draft.scenarios.some((s) => s.firstMessage.trim())) {
    problems.push({ tab: "scenarios", index: 0, message: "시작 상황에 첫 대사를 하나 이상 입력하세요" });
  }
  return problems;
}

export type DraftCheck = { ok: true; data: CharacterDraft } | ({ ok: false } & DraftProblem);

/** 스키마 검증 + (등록 시) 필수 항목 확인. 첫 번째 문제만 돌려준다. */
export function checkDraft(input: unknown, opts: { publish: boolean }): DraftCheck {
  const parsed = characterDraftSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return issue ? { ok: false, ...problemFromIssue(issue) } : { ok: false, tab: EDITOR_TABS[0], message: "입력값을 확인하세요" };
  }
  if (opts.publish) {
    const [problem] = publishRequirements(parsed.data);
    if (problem) return { ok: false, ...problem };
  }
  return { ok: true, data: parsed.data };
}

export function newDraftId() {
  return nanoid(12);
}

export function emptyScenario(): DraftScenario {
  return {
    id: newDraftId(),
    title: "",
    situation: "",
    firstMessage: "",
    date: "",
    location: "",
    playGuide: "",
    replySuggestions: [],
  };
}

export function emptyKeywordBook(): DraftKeywordBook {
  return { id: newDraftId(), title: "", keywords: [], content: "" };
}

export function emptyDraft(): CharacterDraft {
  return {
    name: "",
    description: "",
    systemPrompt: "",
    details: {},
    images: [],
    scenarios: [emptyScenario()],
    keywordBooks: [],
    creatorComment: "",
    categoryId: null,
    tags: [],
    pairing: "",
    visibility: "public",
    isAdult: false,
    recommendedModel: null,
    chatSettings: {},
    voice: null,
    isExclusive: false,
    nonCommercial: false,
  };
}

type CharacterSource = Pick<
  Character,
  | "name"
  | "description"
  | "systemPrompt"
  | "details"
  | "images"
  | "scenarios"
  | "keywordBooks"
  | "creatorComment"
  | "categoryId"
  | "pairing"
  | "visibility"
  | "isAdult"
  | "recommendedModel"
  | "chatSettings"
  | "voice"
  | "isExclusive"
  | "nonCommercial"
> & { tags: string[] };

const pick = <T extends string>(values: readonly T[], value: string, fallback: T): T =>
  (values as readonly string[]).includes(value) ? (value as T) : fallback;

/** DB 캐릭터를 편집용 초안으로 바꾼다. 시작 상황이 없으면 빈 항목 하나를 둔다. */
export function draftFromCharacter(c: CharacterSource): CharacterDraft {
  return {
    name: c.name,
    description: c.description,
    systemPrompt: c.systemPrompt,
    details: { ...c.details },
    images: c.images.map((i) => ({
      id: i.id,
      url: i.url,
      emotion: i.emotion,
      ...(i.hidden ? { hidden: true } : {}),
      ...(i.code ? { code: i.code } : {}),
    })),
    scenarios: c.scenarios.length
      ? c.scenarios.map((s) => ({ ...emptyScenario(), ...s, replySuggestions: [...(s.replySuggestions ?? [])] }))
      : [emptyScenario()],
    keywordBooks: c.keywordBooks.map((b) => ({ id: b.id, title: b.title ?? "", keywords: [...b.keywords], content: b.content })),
    creatorComment: c.creatorComment,
    categoryId: c.categoryId,
    tags: [...c.tags],
    pairing: isPairing(c.pairing) ? c.pairing : "",
    visibility: pick(VISIBILITIES, c.visibility, "public"),
    isAdult: c.isAdult,
    recommendedModel: c.recommendedModel,
    chatSettings: { ...c.chatSettings },
    voice: c.voice && isValidVoice(c.voice.model, c.voice.voice) ? { ...c.voice } : null,
    isExclusive: c.isExclusive,
    nonCommercial: c.nonCommercial,
  };
}

/**
 * 임시 저장 스냅샷·불러온 데이터 등 형식이 오래됐을 수 있는 폼을 초안으로 되살린다.
 * 검증에 실패하면 알 수 있는 항목만 빈 초안에 덮어쓴다.
 */
export function draftFromUnknown(data: unknown): CharacterDraft {
  const parsed = characterDraftSchema.safeParse(data);
  if (parsed.success) return withScenario(parsed.data);
  const base = emptyDraft();
  if (!data || typeof data !== "object") return base;
  // 항목별로 검증해 읽을 수 있는 값만 살린다.
  const source = data as Record<string, unknown>;
  const recovered: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(characterDraftSchema.shape)) {
    if (!(key in source)) continue;
    const parsedField = (field as z.ZodType).safeParse(source[key]);
    if (parsedField.success) recovered[key] = parsedField.data;
  }
  return withScenario({ ...base, ...(recovered as Partial<CharacterDraft>) });
}

function withScenario(draft: CharacterDraft): CharacterDraft {
  return draft.scenarios.length ? draft : { ...draft, scenarios: [emptyScenario()] };
}

/** 내 다른 캐릭터·스냅샷에서 가져온 내용에 새 항목 ID를 붙인다 (목록 key 충돌 방지). */
export function withFreshIds(draft: CharacterDraft): CharacterDraft {
  return {
    ...draft,
    images: draft.images.map((i) => ({ ...i, id: newDraftId() })),
    scenarios: draft.scenarios.map((s) => ({ ...s, id: newDraftId() })),
    keywordBooks: draft.keywordBooks.map((b) => ({ ...b, id: newDraftId() })),
  };
}

import { PERSONA_DESCRIPTION_MAX, PERSONA_NAME_MAX } from "@/components/me/limits";
import { canCropUpload } from "@/lib/image-crop";
import { FACE_ZOOM_MAX, sameFace, storedFace } from "@/lib/face-frame";
import { COMMAND_TEMPLATE_MAX, COMMAND_TEMPLATES_TOTAL, compileCommand } from "@/lib/command-template";
import { REPLY_FORMATS } from "@/lib/reply-layout";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { CastMember, Character, CharacterDetails } from "@/db/schema";
import {
  CAST_MAX,
  CHARACTER_AI_SUMMARY_MAX,
  CHARACTER_IMAGES_MAX,
  CHARACTER_NAME_MAX,
  CHARACTER_PROMPT_MAX,
  CHARACTER_TAGLINE_MAX,
  CHARACTER_TAGS_MAX,
  DEFAULT_OUTPUT_MULTIPLIER,
  DEFAULT_THINKING_EFFORT,
  KEYWORD_BOOKS_MAX,
  LOREBOOK_DEFAULT_LIMIT,
  LOREBOOK_MAX_LIMIT,
  OUTPUT_MULTIPLIERS,
  SCENARIOS_MAX,
  THINKING_EFFORTS,
} from "@/lib/config";
import { INTRO_HTML_MAX, introHtml, INTRO_IMAGES_MAX, introLimit, introMarkdown, storedIntroduction } from "@/lib/intro-design";
import { splitIntroduction } from "@/lib/character-intro";
import { pairingFromTaxonomy } from "@/lib/pairing";
import { MAIN_CAST_ID, pruneImageCast } from "@/lib/cast-assets";
import { COVER_LABEL } from "@/lib/chat-format";
import { commandNameProblem, CREATOR_COMMAND_LIMITS, normalizeCommandName } from "@/lib/chat-commands";
import { IMAGE_CODE_MAX, IMAGE_CODE_RE } from "@/lib/chat-markdown";
import { isSeedImagePath } from "@/lib/seed-images";
import { legacyMultiplier, legacyThinkingEffort } from "@/lib/model-output";
import { DEFAULT_SYSTEM_TEMPLATE, isSystemTemplate, SYSTEM_TEMPLATES } from "@/lib/system-template";
import { castProblems, isEmptyCastMember, type CastProblemField } from "@/lib/validation/cast";
import { gameFrom, gameRequirements, gameSchema } from "@/lib/validation/game";
import { statusWindowFrom, statusWindowRequirements, statusWindowSchema, storedStatusWindow } from "@/lib/validation/status-window";

/*
 * 캐릭터 제작 화면의 초안 스키마. 클라이언트(저장 전 검사·탭 이동)와 서버 액션(최종 검증)이 같은 규칙을 쓴다.
 * 탭·항목·한도·필수 항목은 투킷 제작 화면을 그대로 옮겼다(2026-10-30 사용자 결정,
 * docs/tookit-character-editor.md).
 */

/** 제작 단계 순서 (투킷과 같은 URL 값. 등장인물(cast)은 2026-12 인물 카드로 더한 아른 고유 탭이다) */
export const EDITOR_TABS = ["profile", "details", "cast", "asset", "start", "keyword", "other"] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

export const EDITOR_TAB_LABELS: Record<EditorTab, string> = {
  profile: "프로필",
  details: "캐릭터 설정",
  cast: "등장인물",
  asset: "캐릭터 에셋",
  start: "시작 상황",
  keyword: "로어북",
  other: "기타 설정 및 등록",
};
/** 수정 화면의 마지막 탭 이름 */
export const EDIT_LAST_TAB_LABEL = "수정 및 등록";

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

/** 화면 입력 제한값 (config.ts에 없는 세부 항목). 투킷 화면 값 */
export const DRAFT_LIMITS = {
  /** 분리 전 캐릭터 정보의 복원 한도 */
  detailInfo: 1000,
  detailShort: 50,
  detailTag: 20,
  detailTags: 10,
  emotion: 20,
  /** 시작 설정 이름: 입력칸은 10자, 저장 검증은 15자 (투킷과 같다) */
  scenarioTitleInput: 10,
  scenarioTitle: 15,
  situation: 2000,
  firstMessage: 500,
  playGuide: 500,
  recommendedPersonas: 3,
  replySuggestion: 200,
  replySuggestions: 3,
  lorebookKeywords: 5,
  lorebookKeyword: 20,
  lorebookContent: 500,
  lorebookTitle: 20,
  lorebookLimitMin: LOREBOOK_DEFAULT_LIMIT,
  tag: 20,
  tagRequestName: 20,
  tagRequestReason: 200,
  updateComment: 500,
  /** 이미지 코드 자동 생성 길이 (투킷 예: kg0mm) */
  imageCode: 5,
} as const;

export const VISIBILITIES = ["public", "private", "link"] as const;
/** 초안의 공개 여부. ''는 아직 고르지 않은 상태(등록할 때 골라야 한다) */
const DRAFT_VISIBILITIES = ["", ...VISIBILITIES] as const;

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

const detailTags = (label: string) =>
  z
    .array(text(label, DRAFT_LIMITS.detailTag))
    .max(DRAFT_LIMITS.detailTags, `${label}은(는) ${DRAFT_LIMITS.detailTags}개까지 입력할 수 있어요`)
    .transform(uniqueNonEmpty)
    .optional();

/**
 * 상세 정보: AI 답변에 쓰지 않는 프로필 정보 (이전 항목은 draftFromCharacter가 상세 프롬프트로 옮긴다).
 * date·location은 2026-12 전 형식이다. 지금은 시작 설정마다 날짜·장소를 받고(scenarioSchema), 이 값은 예전 초안을 불러올 때
 * 비어 있는 시작 설정을 채우는 데만 쓴다(scenarioStart).
 */
const detailsSchema = z.object({
  info: text("캐릭터 정보", DRAFT_LIMITS.detailInfo).optional(),
  height: text("키", DRAFT_LIMITS.detailShort).optional(),
  weight: text("몸무게", DRAFT_LIMITS.detailShort).optional(),
  jobs: detailTags("직업"),
  interestTags: detailTags("관심사"),
  likeTags: detailTags("좋아하는 것"),
  dislikeTags: detailTags("싫어하는 것"),
  date: text("날짜", DRAFT_LIMITS.detailShort).optional(),
  location: text("장소", DRAFT_LIMITS.detailShort).optional(),
});
export type DraftDetails = z.infer<typeof detailsSchema>;

const cropSchema = z.object({
  source: imageUrl, url: imageUrl,
  x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  zoom: z.number().min(1).max(4), turn: z.number().int().min(0).max(3),
});

const faceSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  zoom: z.number().min(1).max(FACE_ZOOM_MAX),
});

const imageSchema = z.object({
  id: idSchema,
  url: imageUrl,
  /** 감정/상황. 비어 있어도 임시 저장은 되고, 등록할 때 에셋(대표 이미지 제외)마다 필요하다(publishRequirements) */
  emotion: z.string().trim().max(DRAFT_LIMITS.emotion, tooLong("감정/상황", DRAFT_LIMITS.emotion)),
  /** 비공개 에셋 (대화 중 등장하면 그 방에서 해금) */
  hidden: z.boolean().optional(),
  /** 이미지 코드 (답변 본문의 img:코드). 제작 화면이 자동으로 붙인다 */
  code: z
    .string()
    .trim()
    .max(IMAGE_CODE_MAX, tooLong("이미지 코드", IMAGE_CODE_MAX))
    .refine((code) => !code || IMAGE_CODE_RE.test(code), "이미지 코드는 글자·숫자·_·- 만 쓸 수 있어요")
    .optional(),
  /** 누구의 이미지인지: 인물 카드 ID · 캐릭터 본인(MAIN_CAST_ID) · 없음(미분류). 지워진 인물을 가리키면 저장할 때 뺀다(pruneDraft) */
  castId: idSchema.optional(),
  /** 대화방 얼굴(원)에 보일 부분 (lib/face-frame.ts). 없으면 기본 위치 */
  face: faceSchema.optional(),
});

/** 이미지 코드는 캐릭터 안에서 겹치면 안 된다 (대소문자 무시). */
const imagesSchema = z
  .array(imageSchema)
  .max(CHARACTER_IMAGES_MAX, `에셋은 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어요`)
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
  title: text("시작 설정 이름", DRAFT_LIMITS.scenarioTitle),
  /** 시작 날짜·시간, 시작 장소: AI 프롬프트의 시작 시점·장소와 첫 답변의 날짜·장소 칩이 된다. 없으면 상세 정보의 예전 값을 쓴다 */
  date: text("시작 날짜·시간", DRAFT_LIMITS.detailShort).optional(),
  location: text("시작 장소", DRAFT_LIMITS.detailShort).optional(),
  // 전문을 두 칸에 나눠 저장한다. 경계의 줄바꿈과 공백도 원문의 일부다.
  situation: z.string().max(DRAFT_LIMITS.situation, "첫 상황은 2,000자를 초과할 수 없습니다."),
  firstMessage: z.string().max(DRAFT_LIMITS.firstMessage, "첫 대사는 500자를 초과할 수 없습니다."),
  recommendedPersonas: z.array(z.object({
    name: text("추천 페르소나 이름", PERSONA_NAME_MAX),
    description: text("추천 페르소나 설정", PERSONA_DESCRIPTION_MAX),
  })).max(DRAFT_LIMITS.recommendedPersonas, "추천 페르소나는 시작 설정마다 3개까지 추가할 수 있어요.").optional(),
  playGuide: z.string().trim().max(DRAFT_LIMITS.playGuide, "플레이 가이드는 500자를 초과할 수 없습니다."),
  replySuggestions: z
    .array(z.string().trim().max(DRAFT_LIMITS.replySuggestion, "추천 답변은 200자를 초과할 수 없습니다."))
    .max(DRAFT_LIMITS.replySuggestions, "추천 답변은 최대 3개까지 추가할 수 있습니다."),
  /** 시작 장면 등장인물 (인물 카드 ID). 지워진 인물은 저장할 때 뺀다(pruneDraft) */
  castIds: z.array(idSchema).max(CAST_MAX).optional(),
  /** 첫 대사 화자 (인물 카드 ID). 없으면 캐릭터 본인 */
  firstSpeakerId: idSchema.optional(),
});

/**
 * 인물 카드. 여기서는 모양과 넉넉한 상한만 보고, 이름·별명 겹침과 글자 수 한도는 castProblems가 한국어로 알린다
 * (초안 스키마의 superRefine과 '등장인물' 탭이 같은 함수를 쓴다).
 */
const castText = (max: number) => z.string().trim().max(max, "입력한 내용이 너무 길어요");
const castMemberSchema = z.object({
  hideOnProfile: z.boolean().optional(),
  id: idSchema,
  name: castText(200),
  aliases: z.array(castText(200)).max(20).transform(uniqueNonEmpty).default([]),
  keywords: z.array(castText(200)).max(20).transform(uniqueNonEmpty).default([]),
  role: castText(1000).default(""),
  profile: castText(20_000).default(""),
  speech: castText(20_000).default(""),
  relations: castText(20_000).default(""),
  /** 얼굴로 쓸 에셋 ID. 지워진 에셋은 저장할 때 뺀다(pruneDraft) */
  imageId: idSchema.optional(),
  /** 항상 불러오기 */
  pinned: z.boolean().optional(),
});

export const keywordBookSchema = z.object({
  id: idSchema,
  title: z.string().trim().max(DRAFT_LIMITS.lorebookTitle, "로어북 제목은 최대 20자까지만 입력할 수 있습니다.").default(""),
  keywords: z
    .array(text("키워드", DRAFT_LIMITS.lorebookKeyword))
    .max(DRAFT_LIMITS.lorebookKeywords, "키워드는 최대 5개까지만 추가할 수 있습니다.")
    .transform(uniqueNonEmpty),
  content: z.string().trim().max(DRAFT_LIMITS.lorebookContent, "로어북 내용은 최대 500자까지만 입력할 수 있습니다."),
});

/** 외부 로어북은 등록 가능한 완성된 행만 한 번에 추가한다. 초안과 같은 길이·개수 규칙을 쓴다. */
export const importedLorebookSchema = keywordBookSchema.omit({ id: true }).superRefine((book, ctx) => {
  if (!book.title) ctx.addIssue({ code: "custom", message: "제목을 입력해 주세요" });
  if (!book.content) ctx.addIssue({ code: "custom", message: "본문을 입력해 주세요" });
  if (!book.keywords.length) ctx.addIssue({ code: "custom", message: "키워드를 입력해 주세요" });
});
export type ImportedLorebook = z.infer<typeof importedLorebookSchema>;

const MULTIPLIER_VALUES = OUTPUT_MULTIPLIERS as readonly number[];
const multiplierSchema = z.number().refine((v) => MULTIPLIER_VALUES.includes(v), "출력량을 다시 골라 주세요");
const THINKING_VALUES = THINKING_EFFORTS.map((t) => t.value) as [string, ...string[]];

/** 권장 최대 출력량 (일괄/개별) */
export const modelConfigSchema = z.object({
  mode: z.enum(["bulk", "individual"]),
  outputLevel: multiplierSchema,
  thinkingLevel: z.enum(THINKING_VALUES),
  models: z
    .array(z.object({ model: z.string().trim().min(1).max(100), outputLevel: multiplierSchema, thinkingLevel: z.enum(THINKING_VALUES) }))
    .max(50),
});
export type DraftModelConfig = z.infer<typeof modelConfigSchema>;

export const DEFAULT_MODEL_CONFIG: DraftModelConfig = {
  mode: "bulk",
  outputLevel: DEFAULT_OUTPUT_MULTIPLIER,
  thinkingLevel: DEFAULT_THINKING_EFFORT,
  models: [],
};

/**
 * 저장된 권장 출력량. 2026-10-30 전 캐릭터·스냅샷은 modelConfig 없이 답변 길이 단계(outputLevel 1~4)·생각 수준만 있으므로
 * 채팅이 쓰는 것과 같은 변환(lib/model-output.ts의 legacyMultiplier·legacyThinkingEffort)으로 옮긴다. 둘 다 없으면 undefined.
 */
export function modelConfigFrom(settings: { modelConfig?: unknown; outputLevel?: unknown; thinkingLevel?: unknown } | null | undefined) {
  const parsed = modelConfigSchema.safeParse(settings?.modelConfig);
  if (parsed.success) return parsed.data;
  const outputLevel = legacyMultiplier(settings?.outputLevel);
  const thinkingLevel = legacyThinkingEffort(settings?.thinkingLevel);
  if (outputLevel === null && thinkingLevel === null) return undefined;
  return {
    ...DEFAULT_MODEL_CONFIG,
    outputLevel: outputLevel ?? DEFAULT_MODEL_CONFIG.outputLevel,
    thinkingLevel: thinkingLevel ?? DEFAULT_MODEL_CONFIG.thinkingLevel,
  };
}

/**
 * 제작자 단축어 (lib/chat-commands.ts). 임시 저장은 쓰다 만 항목도 받고(빈 항목은 pruneDraft가 버린다),
 * 이름·지시가 빈 항목은 등록할 때 막는다(publishRequirements). 이름 규칙·겹침은 언제나 검사한다.
 */
const commandSchema = z.object({
  format: z.enum(REPLY_FORMATS).optional(),
  template: z.string().max(COMMAND_TEMPLATE_MAX, tooLong("단축어 양식", COMMAND_TEMPLATE_MAX)).optional(),
  id: idSchema,
  name: z.string().max(100, "단축어 이름이 너무 길어요").transform(normalizeCommandName),
  description: text("단축어 설명", CREATOR_COMMAND_LIMITS.description).default(""),
  instruction: text("단축어 지시", CREATOR_COMMAND_LIMITS.instruction),
});

const commandsSchema = z
  .array(commandSchema)
  .max(CREATOR_COMMAND_LIMITS.count, `단축어는 최대 ${CREATOR_COMMAND_LIMITS.count}개까지 만들 수 있어요`)
  .superRefine((commands, ctx) => {
    if (commands.reduce((sum, c) => sum + (c.template?.length ?? 0), 0) > COMMAND_TEMPLATES_TOTAL) {
      ctx.addIssue({ code: "custom", message: "단축어 HTML 양식은 모두 합쳐 30,000자까지 쓸 수 있어요." });
    }
    commands.forEach((command, index) => {
      if (!command.name) return;
      const problem = commandNameProblem(command.name, commands.slice(0, index).map((c) => c.name));
      if (problem) ctx.addIssue({ code: "custom", path: [index, "name"], message: problem });
    });
  });

const chatSettingsSchema = z
  .object({
    modelConfig: modelConfigSchema.optional(),
    /** 제작자 단축어 (최대 10개) */
    commands: commandsSchema.optional(),
    /** 로어북 적용 개수 (5~15, 투킷 기본 5) */
    prioritizeUserKeywords: z.boolean().optional(),
    lorebookMax: z.number().int().min(DRAFT_LIMITS.lorebookLimitMin).max(LOREBOOK_MAX_LIMIT).optional(),
    /** 고정 상태창 (lib/validation/status-window.ts) */
    statusWindow: statusWindowSchema.optional(),
    game: gameSchema.optional(),
  })
  .refine(s => !s.game || !s.statusWindow, { path: ["game"], message: "게임 현황과 고정 상태창은 함께 사용할 수 없어요" })
  .default({});

export const characterDraftSchema = z
  .object({
    name: z.string().trim().max(CHARACTER_NAME_MAX, "이름은 20자를 초과할 수 없습니다."),
    description: z.string().max(INTRO_HTML_MAX, tooLong("작품 소개", INTRO_HTML_MAX)),
    introFormat: z.enum(["plain", "markdown", "html"]).default("plain"),
    aiSummary: z.string().max(CHARACTER_AI_SUMMARY_MAX, tooLong("AI용 인물 요약", CHARACTER_AI_SUMMARY_MAX)).trim(),
    /** 한 줄 소개 (선택): 목록 카드·검색·공유 미리보기에 소개 대신 보인다. 한 줄이라 줄바꿈은 띄어쓰기로 바꾼다. 2026-12 전 초안에는 없다 */
    tagline: z
      .string()
      .trim()
      .max(CHARACTER_TAGLINE_MAX, tooLong("한 줄 소개", CHARACTER_TAGLINE_MAX))
      .transform((line) => line.replace(/\s+/g, " "))
      .default(""),
    /** 목록 표지(썸네일) 주소 (선택). 비우면 대표 이미지가 표지가 된다. 2026-12 전 초안에는 없다 */
    coverImage: z.union([z.literal(""), imageUrl]).default(""),
    imageCrops: z.object({ main: cropSchema.optional(), cover: cropSchema.optional(), assets: z.array(cropSchema).max(CHARACTER_IMAGES_MAX).optional() }).optional(),
    systemTemplate: z.enum(SYSTEM_TEMPLATES).default(DEFAULT_SYSTEM_TEMPLATE),
    /** 캐릭터 상세 프롬프트 (글자 수 한도는 아래 superRefine) */
    systemPrompt: z.string().trim(),
    details: detailsSchema,
    images: imagesSchema,
    scenarios: z.array(scenarioSchema).max(SCENARIOS_MAX, "시작 설정은 최대 2개까지 추가할 수 있습니다."),
    keywordBooks: z.array(keywordBookSchema).max(KEYWORD_BOOKS_MAX, `로어북은 최대 ${KEYWORD_BOOKS_MAX}개까지 만들 수 있어요`),
    /** 인물 카드 (메인 프롬프트와 따로 저장). 2026-12 전 초안·스냅샷에는 없다 */
    cast: z.array(castMemberSchema).max(50).default([]),
    categoryId: z.string().trim().max(64).nullable(),
    tags: z
      .array(z.string().max(100))
      .max(CHARACTER_TAGS_MAX, "해시태그는 최대 10개까지만 추가할 수 있습니다.")
      .transform((tags) => uniqueNonEmpty(tags.map(normalizeTag))),
    visibility: z.enum(DRAFT_VISIBILITIES, "공개 범위를 선택해 주세요."),
    isAdult: z.boolean(),
    recommendedModel: z.string().trim().max(100).nullable(),
    chatSettings: chatSettingsSchema,
    /** 드립 온리 (단독 공개) */
    isExclusive: z.boolean().default(false),
    /** 연결한 세계관 ID (lib/worlds). 내 세계관인지는 저장할 때 서버가 확인한다. 이전 임시 저장 내역에는 없어 null로 읽는다 */
    worldId: z.uuid("세계관을 다시 골라 주세요").nullable().default(null),
  })
  .superRefine((draft, ctx) => {
    const limit = introLimit(draft.introFormat);
    const source = draft.details.info ? splitIntroduction(draft).description : draft.description;
    if (Math.max(source.length, draft.description.length) > limit) {
      ctx.addIssue({ code: "custom", path: ["description"], message: tooLong("작품 소개", limit) });
    } else if (draft.introFormat === "html") {
      const { error } = introHtml(source, draft.images);
      if (error) ctx.addIssue({ code: "custom", path: ["description"], message: error });
    } else if (draft.introFormat === "markdown") {
      const state = { images: 0, overflow: 0 };
      introMarkdown(source.trim(), draft.images, state);
      if (state.overflow) ctx.addIssue({ code: "custom", path: ["description"], message: `작품 소개에는 공개 에셋을 ${INTRO_IMAGES_MAX}장까지 넣을 수 있어요.` });
    }
    for (const key of ["main", "cover"] as const) {
      const crop = draft.imageCrops?.[key];
      if (!crop) continue;
      const url = key === "main" ? draft.images[0]?.url : draft.coverImage;
      if (!canCropUpload(crop.source) || !canCropUpload(crop.url) || crop.url !== url || draft.images.some(i => i.hidden && (i.url === crop.source || i.url === crop.url))) {
        ctx.addIssue({ code: "custom", path: [key === "main" ? "images" : "coverImage"], message: "조정한 그림이나 원본이 비공개이거나 교체됐어요. 이미지를 다시 골라 주세요." });
      }
    }
    for (const crop of draft.imageCrops?.assets ?? []) {
      const asset = draft.images.find(i => i.url === crop.url);
      if (!asset || !canCropUpload(crop.source) || !canCropUpload(crop.url) ||
          (!asset.hidden && draft.images.some(i => i.hidden && i.url === crop.source))) {
        ctx.addIssue({ code: "custom", path: ["images"], message: "조정한 에셋과 원본의 공개 설정을 확인해 주세요." });
      }
    }
    if (draft.coverImage && draft.images.some((i) => i.hidden && i.url === draft.coverImage)) {
      ctx.addIssue({ code: "custom", path: ["coverImage"], message: "비공개 에셋은 썸네일로 쓸 수 없어요. 다른 그림을 골라 주세요." });
    }
    if (draft.systemPrompt.length > CHARACTER_PROMPT_MAX) {
      ctx.addIssue({ code: "custom", path: ["systemPrompt"], message: "캐릭터 상세 설정 최대 길이를 초과했어요" });
    }
    for (const problem of castProblems(draft.cast, draft.name, new Set(draft.images.map((i) => i.id)))) {
      ctx.addIssue({ code: "custom", path: ["cast", problem.index, problem.field], message: problem.message });
    }
  });

/** 이전 소개를 복사했다는 표시는 편집기에서만 쓰고 저장 검사에서 제거한다. */
export type CharacterDraft = z.infer<typeof characterDraftSchema> & { introMigrated?: boolean };
export type DraftCastMember = CharacterDraft["cast"][number];
export type DraftScenario = CharacterDraft["scenarios"][number];
export type DraftImage = CharacterDraft["images"][number];
export type DraftKeywordBook = CharacterDraft["keywordBooks"][number];
export type DraftChatSettings = CharacterDraft["chatSettings"];
export type DraftCommand = NonNullable<DraftChatSettings["commands"]>[number];

/** 등록 검사에서 입력칸을 빨갛게 표시할 위치 */
export type DraftField =
  | "aiSummary"
  | "image"
  | "coverImage"
  | "name"
  | "tagline"
  | "description"
  | "systemPrompt"
  | "game"
  | "emotion"
  | "recommendedPersonas"
  | "scenarioTitle"
  | "situation"
  | "firstMessage"
  | "lorebookTitle"
  | "lorebookKeywords"
  | "lorebookContent"
  | "commandName"
  | "commandInstruction"
  | "castName"
  | "castAliases"
  | "castKeywords"
  | "castRole"
  | "castCard"
  | "visibility"
  | "category"
  | "tags"
  | "recommendedModel";

export type DraftProblem = {
  tab: EditorTab;
  message: string;
  /** 시작 상황·로어북·이미지·단축어처럼 목록 항목에서 난 문제의 위치 */
  index?: number;
  field?: DraftField;
};

/** zod 이슈 경로로 해당 입력이 있는 탭을 찾는다. */
export function tabForPath(path: readonly PropertyKey[]): EditorTab {
  const [head, index] = path;
  switch (head) {
    case "name":
    case "tagline":
    case "description":
    case "coverImage":
      return "profile";
    case "images":
      return index === 0 ? "profile" : "asset";
    case "aiSummary":
    case "systemTemplate":
    case "systemPrompt":
    case "details":
    case "worldId":
      return "details";
    case "cast":
      return "cast";
    case "scenarios":
      return "start";
    case "keywordBooks":
      return "keyword";
    case "chatSettings":
      if (index === "statusWindow" || index === "game") return "details";
      return (index === "lorebookMax" || index === "prioritizeUserKeywords") ? "keyword" : "other";
    default:
      return "other";
  }
}

/** 인물 카드 이슈 경로의 항목 이름 → 빨갛게 표시할 입력칸 */
const CAST_FIELDS: Record<string, DraftField> = {
  name: "castName",
  aliases: "castAliases",
  keywords: "castKeywords",
  role: "castRole",
  profile: "castCard",
  speech: "castCard",
  relations: "castCard",
} satisfies Record<CastProblemField | "speech" | "relations", DraftField>;

function problemFromIssue(issue: z.ZodError["issues"][number]): DraftProblem {
  const [head, index, key, field] = issue.path;
  const problem: DraftProblem = { tab: tabForPath(issue.path), message: issue.message };
  if (head === "tagline" || head === "coverImage" || head === "description" || head === "aiSummary") problem.field = head;
  if ((head === "scenarios" || head === "keywordBooks" || head === "images" || head === "cast") && typeof index === "number") problem.index = index;
  if (head === "scenarios" && (key === "situation" || key === "firstMessage")) problem.field = key;
  if (head === "cast" && typeof key === "string" && CAST_FIELDS[key]) problem.field = CAST_FIELDS[key];
  if (head === "chatSettings" && index === "game") problem.field = "game";
  // 단축어: chatSettings.commands[i].name·instruction
  if (head === "chatSettings" && index === "commands" && typeof key === "number") {
    problem.index = key;
    if (field === "name") problem.field = "commandName";
    if (field === "instruction") problem.field = "commandInstruction";
  }
  return problem;
}

const isBlank = (value: string | undefined) => !value?.trim();

/** 시작 설정에 쓴 내용이 하나도 없는지 (빈 추가 설정은 저장할 때 버린다) */
export function isEmptyScenario(s: DraftScenario) {
  return (
    isBlank(s.title) &&
    isBlank(s.situation) &&
    isBlank(s.firstMessage) &&
    isBlank(s.playGuide) &&
    !s.recommendedPersonas?.some(p => !isBlank(p.name) || !isBlank(p.description)) &&
    isBlank(s.date) &&
    isBlank(s.location) &&
    s.replySuggestions.every(isBlank)
  );
}

/**
 * 시작 설정의 날짜·장소. 시작 설정에 값(빈 글 포함)이 있으면 그 값을, 키가 없는 예전 초안이면 상세 정보의 날짜·장소를 쓴다.
 * 제작자가 일부러 비운 칸('')은 상세 정보로 다시 채우지 않는다.
 */
export function scenarioStart(
  scenario: { date?: unknown; location?: unknown },
  details: { date?: unknown; location?: unknown } | null | undefined,
) {
  const pickText = (own: unknown, legacy: unknown) => (typeof own === "string" ? own.trim() : typeof legacy === "string" ? legacy.trim() : "");
  return { date: pickText(scenario.date, details?.date), location: pickText(scenario.location, details?.location) };
}

/** 내용과 키워드가 모두 빈 로어북 (저장할 때 버린다) */
export function isEmptyKeywordBook(b: DraftKeywordBook) {
  return isBlank(b.content) && b.keywords.length === 0;
}

/** 이름·설명·지시가 모두 빈 단축어 (저장할 때 버린다) */
export function isEmptyCommand(c: DraftCommand) {
  return isBlank(c.name) && isBlank(c.description) && isBlank(c.instruction) && !c.template?.trim();
}

/**
 * 저장 전 정리 (투킷과 같다): 빈 추가 시작 설정·빈 로어북·빈 추천 답변을 버린다. 기본 시작 설정(첫 항목)은 남긴다.
 * 손댄 곳이 없는 인물 카드도 버리고(얼굴 이미지·항상 불러오기만 정한 카드는 버리지 않고 저장 검사가 이름을 요구한다),
 * 지워진 에셋·인물을 가리키는 값(카드 얼굴·시작 장면 등장인물·첫 대사 화자·에셋 인물 분류)은 뺀다.
 */
export function pruneDraft(draft: CharacterDraft): CharacterDraft {
  const imageIds = new Set(draft.images.map((i) => i.id));
  const cast = draft.cast
    .filter((m) => !isEmptyCastMember(m, imageIds))
    .map((m) => (m.imageId && !imageIds.has(m.imageId) ? { ...m, imageId: undefined } : m));
  const castIds = new Set(cast.map((m) => m.id));
  // 지워진 인물로 분류한 에셋은 미분류로 되돌린다 (캐릭터 본인 분류는 남긴다).
  const images = pruneImageCast(draft.images, castIds);
  const scenarios = draft.scenarios
    .filter((s, i) => i === 0 || !isEmptyScenario(s))
    .map((s) => {
      const { castIds: present, firstSpeakerId: speaker, recommendedPersonas, ...rest } = s;
      const recommendations = recommendedPersonas?.filter(p => !isBlank(p.name) || !isBlank(p.description));
      const kept = (present ?? []).filter((id) => castIds.has(id));
      return {
        ...rest,
        ...(recommendations?.length ? { recommendedPersonas: recommendations } : {}),
        replySuggestions: s.replySuggestions.filter((r) => !isBlank(r)),
        // 인물 카드를 쓰지 않는 시작 설정에는 키를 남기지 않는다 (저장되는 모양이 인물 카드를 넣기 전과 같다).
        ...(kept.length ? { castIds: kept } : {}),
        ...(speaker && castIds.has(speaker) ? { firstSpeakerId: speaker } : {}),
      };
    });
  const commands = draft.chatSettings.commands?.filter((c) => !isEmptyCommand(c));
  return {
    ...draft,
    images,
    cast,
    scenarios,
    keywordBooks: draft.keywordBooks.filter((b) => !isEmptyKeywordBook(b)),
    ...(commands ? { chatSettings: { ...draft.chatSettings, commands } } : {}),
  };
}

/** 시작 설정 하나의 필수 항목 (이름·첫 상황·첫 대사) */
function scenarioProblems(s: DraftScenario, index: number): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (s.recommendedPersonas?.some(p => isBlank(p.name) !== isBlank(p.description))) {
    problems.push({ tab: "start", index, field: "recommendedPersonas", message: "추천 페르소나의 이름과 설정을 모두 입력해 주세요." });
  }
  if (isBlank(s.title)) problems.push({ tab: "start", index, field: "scenarioTitle", message: "시작 설정 이름을 입력해 주세요." });
  if (isBlank(s.situation)) problems.push({ tab: "start", index, field: "situation", message: "첫 상황을 입력해 주세요." });
  if (isBlank(s.firstMessage)) problems.push({ tab: "start", index, field: "firstMessage", message: "첫 대사를 입력해 주세요." });
  return problems;
}

/**
 * 채팅 테스트를 시작할 수 있는지 (투킷: 필수 정보를 모두 채워야 대화를 시작할 수 있다).
 * 프로필(대표 이미지·이름·소개)·상세 프롬프트·고른 시작 설정이 모두 있어야 한다. 기타 설정(공개 여부·카테고리 등)은 보지 않는다.
 */
export function canPreview(
  draft: Pick<CharacterDraft, "name" | "description" | "systemPrompt" | "images" | "scenarios"> & Partial<Pick<CharacterDraft, "aiSummary" | "introFormat">>,
  scenarioIndex = 0,
) {
  const scenario = draft.scenarios[scenarioIndex] ?? draft.scenarios[0];
  return Boolean(
    draft.images[0] &&
      !isBlank(draft.name) &&
      draft.description.length <= introLimit(draft.introFormat) &&
      !isBlank(storedIntroduction(draft).description) &&
      (draft.aiSummary?.length ?? 0) <= CHARACTER_AI_SUMMARY_MAX &&
      !isBlank(draft.systemPrompt) &&
      scenario &&
      scenario.situation.length <= DRAFT_LIMITS.situation &&
      scenario.firstMessage.length <= DRAFT_LIMITS.firstMessage &&
      scenarioProblems(scenario, scenarioIndex).length === 0,
  );
}

/** 등록(공개) 전에 꼭 채워야 하는 항목 (투킷 필수 항목). 탭 순서대로 모두 돌려준다 */
export function publishRequirements(draft: CharacterDraft): DraftProblem[] {
  const problems: DraftProblem[] = [];
  if (!draft.images[0]) problems.push({ tab: "profile", field: "image", message: "기본 이미지를 반드시 등록해주세요." });
  if (isBlank(draft.name)) problems.push({ tab: "profile", field: "name", message: draft.chatSettings.game ? "게임 제목을 입력해 주세요." : "캐릭터 이름을 입력해 주세요." });
  if (isBlank(storedIntroduction(draft).description)) problems.push({ tab: "profile", field: "description", message: "작품 소개를 입력해 주세요." });
  if (isBlank(draft.systemPrompt)) problems.push({ tab: "details", field: "systemPrompt", message: draft.chatSettings.game ? "세계관과 등장인물을 입력해 주세요." : "캐릭터 상세 정보를 입력해 주세요." });
  draft.images.forEach((image, index) => {
    if (index > 0 && isBlank(image.emotion)) problems.push({ tab: "asset", index, field: "emotion", message: "감정/상황을 선택해주세요." });
  });
  if (draft.chatSettings.game) {
    for (const message of gameRequirements(draft.chatSettings.game)) problems.push({ tab: "details", field: "game", message });
  }
  for (const message of statusWindowRequirements(draft.chatSettings.statusWindow)) problems.push({ tab: "details", message });
  draft.scenarios.forEach((s, index) => problems.push(...scenarioProblems(s, index)));
  draft.keywordBooks.forEach((b, index) => {
    if (isBlank(b.title)) problems.push({ tab: "keyword", index, field: "lorebookTitle", message: "로어북 제목을 입력해 주세요." });
    if (isBlank(b.content)) problems.push({ tab: "keyword", index, field: "lorebookContent", message: "로어북 내용을 입력해 주세요." });
    if (b.keywords.length === 0) {
      problems.push({ tab: "keyword", index, field: "lorebookKeywords", message: "키워드는 최소 1개 이상이어야 합니다." });
    }
  });
  (draft.chatSettings.commands ?? []).forEach((c, index) => {
    if (c.format === "custom") {
      const { error, text } = compileCommand(c.template ?? "");
      const privateUrl = draft.images.some(i => i.hidden && i.url && text.includes(i.url));
      if (error || privateUrl) problems.push({ tab: "other", index, message: error || "단축어 양식에서 비공개 에셋 주소를 빼 주세요." });
    }
    if (isBlank(c.name)) problems.push({ tab: "other", index, field: "commandName", message: "단축어 이름을 입력해 주세요." });
    if (isBlank(c.instruction)) problems.push({ tab: "other", index, field: "commandInstruction", message: "단축어 지시를 입력해 주세요." });
  });
  if (!draft.visibility) problems.push({ tab: "other", field: "visibility", message: "공개 범위를 선택해 주세요." });
  if (!draft.categoryId) problems.push({ tab: "other", field: "category", message: "카테고리를 선택해 주세요." });
  if (draft.tags.length === 0) problems.push({ tab: "other", field: "tags", message: "해시태그는 최소 1개 이상이어야 합니다." });
  if (!draft.recommendedModel) problems.push({ tab: "other", field: "recommendedModel", message: "권장 모델을 선택해주세요" });
  return problems;
}

/** 필수 항목이 빠진 탭 이름 목록 → 「프로필, 시작 상황 탭의 필수 항목을 입력해 주세요」 */
export function requiredTabsMessage(problems: DraftProblem[]) {
  const tabs = EDITOR_TABS.filter((t) => problems.some((p) => p.tab === t)).map((t) => EDITOR_TAB_LABELS[t]);
  return tabs.length ? `${tabs.join(", ")} 탭의 필수 항목을 입력해 주세요` : "각 탭의 필수 항목을 입력해 주세요";
}

export type DraftCheck = { ok: true; data: CharacterDraft } | ({ ok: false; problems: DraftProblem[] } & DraftProblem);

/** 스키마 검증 + 정리 + (등록 시) 필수 항목 확인. 첫 문제를 앞에 두고 등록 문제는 모두 돌려준다. */
export function checkDraft(input: unknown, opts: { publish: boolean }): DraftCheck {
  // 분리 전 화면에서 보낸 입력도 같은 경로로 옮긴다. 잘못된 필드 타입은 스키마가 그대로 검사한다.
  if (input && typeof input === "object" && "description" in input && typeof input.description === "string") {
    const source = input as Record<string, unknown>;
    if (source.aiSummary == null) input = { ...source, aiSummary: source.introFormat && source.introFormat !== "plain" ? "" : input.description };
  }
  const parsed = characterDraftSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(problemFromIssue);
    const first = problems[0] ?? { tab: EDITOR_TABS[0], message: "입력값을 확인하세요" };
    return { ok: false, ...first, problems: problems.length ? problems : [first] };
  }
  const data = pruneDraft(parsed.data);
  if (data.chatSettings.game) data.systemTemplate = "simulation";
  data.description = data.description.trim();
  if (data.details.info) {
    const { description, details } = splitIntroduction(data);
    Object.assign(data, { description, details });
  }
  if (opts.publish) {
    const problems = publishRequirements(data);
    if (problems.length) return { ok: false, ...problems[0], message: requiredTabsMessage(problems), problems };
  }
  return { ok: true, data };
}

export function newDraftId() {
  return nanoid(12);
}

const CODE_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** 이미지 코드(Slug) 자동 생성: 소문자·숫자 5자, 이미 쓴 코드와 겹치지 않게 */
export function newImageCode(taken: Iterable<string> = []) {
  const used = new Set([...taken].map((c) => c.toLowerCase()));
  for (;;) {
    let code = "";
    for (let i = 0; i < DRAFT_LIMITS.imageCode; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    if (!used.has(code)) return code;
  }
}

/** 코드가 없는 이미지에 코드를 붙인다 (대표 이미지 포함) */
export function withImageCodes<T extends { code?: string }>(images: T[]): T[] {
  const taken = images.map((i) => i.code ?? "").filter(Boolean);
  return images.map((image) => {
    if (image.code) return image;
    const code = newImageCode(taken);
    taken.push(code);
    return { ...image, code };
  });
}

export function emptyScenario(title = ""): DraftScenario {
  return { id: newDraftId(), title, date: "", location: "", situation: "", firstMessage: "", playGuide: "", replySuggestions: ["", "", ""] };
}

/** 기본 시작 설정의 기본 이름 */
export const DEFAULT_SCENARIO_TITLE = "기본 설정";

export function emptyKeywordBook(index: number): DraftKeywordBook {
  return { id: newDraftId(), title: `로어북 ${index}`, keywords: [], content: "" };
}

export function emptyCastMember(): DraftCastMember {
  return { id: newDraftId(), name: "", aliases: [], keywords: [], role: "", profile: "", speech: "", relations: "" };
}

export function emptyDraft(): CharacterDraft {
  return {
    name: "",
    description: "",
    aiSummary: "",
    introFormat: "plain",
    tagline: "",
    coverImage: "",
    systemTemplate: DEFAULT_SYSTEM_TEMPLATE,
    systemPrompt: "",
    details: {},
    images: [],
    scenarios: [emptyScenario(DEFAULT_SCENARIO_TITLE)],
    keywordBooks: [],
    cast: [],
    categoryId: null,
    tags: [],
    visibility: "",
    isAdult: false,
    recommendedModel: null,
    chatSettings: { modelConfig: DEFAULT_MODEL_CONFIG, lorebookMax: DRAFT_LIMITS.lorebookLimitMin, prioritizeUserKeywords: true },
    isExclusive: false,
    worldId: null,
  };
}

type CharacterSource = Pick<
  Character,
  | "name"
  | "description"
  | "systemTemplate"
  | "systemPrompt"
  | "details"
  | "images"
  | "scenarios"
  | "keywordBooks"
  | "categoryId"
  | "visibility"
  | "isAdult"
  | "recommendedModel"
  | "chatSettings"
  | "isExclusive"
> & {
  tags: string[];
  pairing?: string;
  aiSummary?: string | null;
  introDesign?: Character["introDesign"];
  cast?: CastMember[] | null;
  worldId?: string | null;
  /** 2026-12 한 줄 소개·목록 표지 (없으면 빈 글) */
  tagline?: string | null;
  coverImage?: string | null;
  imageCrops?: Character["imageCrops"];
};

/**
 * 2026-10-30 전에 관계 장르를 직접 고른 캐릭터는 저장할 때 카테고리·해시태그로 다시 계산되므로(lib/pairing.ts pairingFromTaxonomy),
 * 그 관계 장르를 나타내는 #BL·#HL·#GL 태그가 없으면 편집 초안에 붙여 둔다. 그래야 다시 저장해도 홈 BL·HL·GL 탭에서 빠지지 않는다.
 * (GL 카테고리 캐릭터는 카테고리만으로 GL이 되므로 #GL을 붙이지 않는다.)
 */
function withPairingTags(tags: string[], pairing: string | undefined, categoryId: string | null) {
  const has = (tag: string) => tags.some((t) => t.trim().toLowerCase() === tag.toLowerCase());
  const needed = [
    ...((pairing === "bl" || pairing === "both") && categoryId !== "bl" && !has("BL") ? ["BL"] : []),
    ...((pairing === "hl" || pairing === "both") && !has("HL") ? ["HL"] : []),
    ...(pairing === "gl" && categoryId !== "gl" && !has("GL") ? ["GL"] : []),
  ];
  // 태그가 이미 10개면 앞에 붙인 관계 장르 태그로 11개가 되고, 저장 검사(최대 10개)가 제작자에게 하나를 지우게 한다.
  // 관계 장르 태그를 조용히 잘라 내면 다시 저장할 때 관계 장르가 '커플링 없음'으로 바뀐다.
  return [...needed, ...tags];
}

const pick = <T extends string>(values: readonly T[], value: string, fallback: T): T =>
  (values as readonly string[]).includes(value) ? (value as T) : fallback;

/** 이전 상세 정보 중 AI 프롬프트로 보내던 항목 (새 화면에서는 상세 프롬프트 앞으로 옮긴다) */
const LEGACY_DETAIL_LABELS: [keyof CharacterDetails, string][] = [
  ["gender", "성별"],
  ["age", "나이"],
  ["job", "직업"],
  ["appearance", "외모"],
  ["personality", "성격"],
  ["speechStyle", "말투"],
  ["likes", "좋아하는 것"],
  ["dislikes", "싫어하는 것"],
  ["interests", "관심사"],
];

const legacyText = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const splitTags = (value: unknown) =>
  legacyText(value)
    .split(/[,，、/]/)
    .map((t) => t.trim().slice(0, DRAFT_LIMITS.detailTag))
    .filter(Boolean)
    .slice(0, DRAFT_LIMITS.detailTags);
const tagList = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/**
 * 이전 형식의 상세 정보(AI에 보내던 성별·나이·외모·성격·말투 등)를 상세 프롬프트 맨 앞 줄로 옮기고, 직업·관심사 등은 칩으로도 살린다.
 * 다시 저장하면 이전 항목은 사라지지만 AI가 읽던 내용은 상세 프롬프트에 남는다.
 */
export function migrateLegacyDetails(details: CharacterDetails, systemPrompt: string, scenarioDate = "", scenarioLocation = "") {
  const lines = LEGACY_DETAIL_LABELS.flatMap(([key, label]) => {
    const value = legacyText(details[key]);
    return value ? [`${label}: ${value}`] : [];
  });
  const prompt = lines.length ? [lines.join("\n"), systemPrompt.trim()].filter(Boolean).join("\n\n") : systemPrompt;
  const next: DraftDetails = {
    info: legacyText(details.info) || undefined,
    height: legacyText(details.height) || undefined,
    weight: legacyText(details.weight) || undefined,
    jobs: tagList(details.jobs).length ? tagList(details.jobs) : splitTags(details.job),
    interestTags: tagList(details.interestTags).length ? tagList(details.interestTags) : splitTags(details.interests),
    likeTags: tagList(details.likeTags).length ? tagList(details.likeTags) : splitTags(details.likes),
    dislikeTags: tagList(details.dislikeTags).length ? tagList(details.dislikeTags) : splitTags(details.dislikes),
    date: legacyText(details.date) || scenarioDate || undefined,
    location: legacyText(details.location) || scenarioLocation || undefined,
  };
  return { details: next, systemPrompt: prompt };
}

/** 저장된 단축어를 편집용으로 (키 순서를 맞춰 다시 만든다) */
function draftCommands(commands: { template?: string; format?: DraftCommand["format"]; id: string; name: string; description?: string; instruction: string }[]): DraftCommand[] {
  return commands.map((c) => ({ id: c.id, name: c.name, description: c.description ?? "", instruction: c.instruction, ...(c.format ? { format: c.format } : {}), ...(c.template ? { template: c.template } : {}) }));
}

/** 기존 작품을 로판으로 옮길 때 카테고리에만 있던 관계 장르를 편집 가능한 태그로 남긴다. */
export function rofanTags(savedCategory: string | null, tags: string[]) {
  return withPairingTags(tags, pairingFromTaxonomy(savedCategory, tags), "rofan");
}

/** DB 캐릭터를 편집용 초안으로 바꾼다. 시작 설정이 없으면 기본 설정 하나를 둔다. */
export function draftFromCharacter(c: CharacterSource, revisionImages?: readonly DraftImage[]): CharacterDraft {
  // 코드가 없던 에셋에 초안이 부여한 코드를 재사용한다. 썸네일만 바꿨을 때 에셋 변경으로 보이지 않게 한다.
  const draftCodes = new Map(revisionImages?.map((image) => [image.id, image.code]));
  const first = c.scenarios[0];
  const migrated = migrateLegacyDetails(c.details, c.systemPrompt, first?.date ?? "", first?.location ?? "");
  const lorebookMax = c.chatSettings.lorebookMax;
  const game = gameFrom(c.chatSettings.game);
  const statusWindow = game ? undefined : statusWindowFrom(c.chatSettings.statusWindow);
  return {
    name: c.name,
    ...splitIntroduction({ ...c, details: migrated.details }),
    ...(c.aiSummary == null && c.description.trim() ? { introMigrated: true } : {}),
    tagline: c.tagline ?? "",
    coverImage: c.coverImage ?? "",
    ...(c.imageCrops ? { imageCrops: c.imageCrops } : {}),
    systemTemplate: game ? "simulation" : isSystemTemplate(c.systemTemplate) ? c.systemTemplate : DEFAULT_SYSTEM_TEMPLATE,
    systemPrompt: migrated.systemPrompt,
    images: withImageCodes(
      c.images.map((i, index) => ({
        id: i.id,
        url: i.url,
        emotion: index === 0 ? i.emotion || COVER_LABEL : i.emotion,
        ...(i.hidden ? { hidden: true } : {}),
        code: i.code || draftCodes.get(i.id),
        ...(i.castId ? { castId: i.castId } : {}),
        ...(storedFace(i.face) ? { face: storedFace(i.face) } : {}),
      })),
    ),
    scenarios: c.scenarios.length
      ? c.scenarios.map((s, i) => ({
          id: s.id,
          title: s.title || (i === 0 ? DEFAULT_SCENARIO_TITLE : `추가 설정 ${i}`),
          ...scenarioStart(s, c.details),
          situation: s.situation,
          firstMessage: s.firstMessage,
          playGuide: s.playGuide ?? "",
          ...(s.recommendedPersonas?.length ? { recommendedPersonas: s.recommendedPersonas } : {}),
          replySuggestions: [0, 1, 2].map((n) => s.replySuggestions?.[n] ?? ""),
          ...(s.castIds?.length ? { castIds: [...s.castIds] } : {}),
          ...(s.firstSpeakerId ? { firstSpeakerId: s.firstSpeakerId } : {}),
        }))
      : [emptyScenario(DEFAULT_SCENARIO_TITLE)],
    keywordBooks: c.keywordBooks.map((b, i) => ({
      id: b.id,
      title: b.title?.trim() || `로어북 ${i + 1}`,
      keywords: [...b.keywords],
      content: b.content,
    })),
    cast: (c.cast ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      aliases: [...(m.aliases ?? [])],
      keywords: [...(m.keywords ?? [])],
      role: m.role ?? "",
      profile: m.profile ?? "",
      speech: m.speech ?? "",
      relations: m.relations ?? "",
      ...(m.imageId ? { imageId: m.imageId } : {}),
      ...(m.pinned ? { pinned: true } : {}),
      ...(m.hideOnProfile ? { hideOnProfile: true } : {}),
    })),
    categoryId: c.categoryId,
    tags: withPairingTags([...c.tags], c.pairing, c.categoryId),
    visibility: pick(VISIBILITIES, c.visibility, "public"),
    isAdult: c.isAdult,
    recommendedModel: c.recommendedModel,
    chatSettings: {
      modelConfig: modelConfigFrom(c.chatSettings) ?? DEFAULT_MODEL_CONFIG,
      prioritizeUserKeywords: c.chatSettings.prioritizeUserKeywords === true,
      // 이전 캐릭터는 지정하지 않으면 15개까지 늘릴 수 있었다.
      lorebookMax: Math.min(LOREBOOK_MAX_LIMIT, Math.max(DRAFT_LIMITS.lorebookLimitMin, lorebookMax ?? LOREBOOK_MAX_LIMIT)),
      ...(c.chatSettings.commands?.length ? { commands: draftCommands(c.chatSettings.commands) } : {}),
      ...(game ? { game } : {}),
      ...(statusWindow ? { statusWindow } : {}),
    },
    isExclusive: c.isExclusive,
    worldId: c.worldId ?? null,
  };
}

/**
 * 임시 저장 스냅샷·불러온 데이터 등 형식이 오래됐을 수 있는 폼을 초안으로 되살린다.
 * 검증에 실패하면 알 수 있는 항목만 빈 초안에 덮어쓴다. 이전 형식 스냅샷(상세 정보 문자열·시작 상황 날짜)은 새 형식으로 옮긴다.
 */
/**
 * 스냅샷 복구용 2026-10-30 전 한도(시작 상황 5개·제목 40·첫 상황·첫 대사 2,000·플레이 가이드 1,000, 로어북 50개·키워드 10개×30·내용 1,000,
 * 상세 정보 200자). 새 한도를 넘는 예전 값 하나 때문에 시작 상황·로어북 전체를 잃지 않게 이 범위면 그대로 살린다.
 */
const legacyString = (max: number) => z.string().trim().max(max);
const LEGACY_RECOVERY: Record<string, z.ZodType> = {
  details: z.object({
    info: legacyString(DRAFT_LIMITS.detailInfo).optional(),
    height: legacyString(200).optional(),
    weight: legacyString(200).optional(),
    jobs: z.array(legacyString(200)).max(DRAFT_LIMITS.detailTags).optional(),
    interestTags: z.array(legacyString(200)).max(DRAFT_LIMITS.detailTags).optional(),
    likeTags: z.array(legacyString(200)).max(DRAFT_LIMITS.detailTags).optional(),
    dislikeTags: z.array(legacyString(200)).max(DRAFT_LIMITS.detailTags).optional(),
    date: legacyString(200).optional(),
    location: legacyString(200).optional(),
  }),
  scenarios: z
    .array(
      scenarioSchema.extend({
        title: legacyString(40),
        date: legacyString(200).optional(),
        location: legacyString(200).optional(),
        // 가져온 긴 원문도 편집기에 살려 두고 저장할 때만 한도를 검사한다.
        situation: z.string(),
        firstMessage: z.string(),
        playGuide: legacyString(1000),
        replySuggestions: z.array(legacyString(DRAFT_LIMITS.replySuggestion)).max(DRAFT_LIMITS.replySuggestions),
      }),
    )
    .max(5),
  keywordBooks: z
    .array(
      z.object({
        id: idSchema,
        title: legacyString(DRAFT_LIMITS.lorebookTitle).default(""),
        keywords: z.array(legacyString(30)).max(10),
        content: legacyString(1000),
      }),
    )
    .max(50),
};

export function draftFromUnknown(data: unknown): CharacterDraft {
  const base = emptyDraft();
  if (!data || typeof data !== "object") return base;
  const source = { ...(data as Record<string, unknown>) };
  // 이전 형식: details에 문자열 항목, scenarios에 date·location, chatSettings.outputLevel
  const rawDetails = (source.details && typeof source.details === "object" ? source.details : {}) as CharacterDetails;
  const rawScenarios = Array.isArray(source.scenarios) ? (source.scenarios as Record<string, unknown>[]) : [];
  const migrated = migrateLegacyDetails(
    rawDetails,
    typeof source.systemPrompt === "string" ? source.systemPrompt : "",
    legacyText(rawScenarios[0]?.date),
    legacyText(rawScenarios[0]?.location),
  );
  const formatted = source.introFormat === "markdown" || source.introFormat === "html";
  const introMigrated = !formatted && source.aiSummary == null && Boolean(legacyText(source.description));
  const intro = splitIntroduction({
    description: legacyText(source.description),
    aiSummary: typeof source.aiSummary === "string" ? source.aiSummary : formatted ? "" : undefined,
    details: migrated.details,
  });
  Object.assign(source, { ...intro, introFormat: source.introFormat ?? "plain" });
  source.systemPrompt = migrated.systemPrompt;
  if (rawScenarios.length) {
    source.scenarios = rawScenarios.map((s) => ({
      id: typeof s.id === "string" ? s.id : newDraftId(),
      title: legacyText(s.title),
      // 2026-10-30~12 초안은 날짜·장소가 상세 정보에만 있다. 키가 없는 시작 설정은 그 값으로 채운다.
      ...scenarioStart(s, rawDetails),
      situation: typeof s.situation === "string" ? s.situation : "",
      firstMessage: typeof s.firstMessage === "string" ? s.firstMessage : "",
      playGuide: legacyText(s.playGuide),
      ...(s.recommendedPersonas ? { recommendedPersonas: s.recommendedPersonas } : {}),
      replySuggestions: [0, 1, 2].map((n) => legacyText((s.replySuggestions as unknown[] | undefined)?.[n])),
      ...(Array.isArray(s.castIds) ? { castIds: s.castIds.filter((id): id is string => typeof id === "string" && Boolean(id)) } : {}),
      ...(typeof s.firstSpeakerId === "string" && s.firstSpeakerId ? { firstSpeakerId: s.firstSpeakerId } : {}),
    }));
  }
  if (source.chatSettings && typeof source.chatSettings === "object") {
    const settings = source.chatSettings as Record<string, unknown>;
    const game = gameFrom(settings.game);
    if (game) source.systemTemplate = "simulation";
    const statusWindow = game ? undefined : statusWindowFrom(settings.statusWindow);
    source.chatSettings = {
      modelConfig: modelConfigFrom(settings),
      lorebookMax: settings.lorebookMax,
      prioritizeUserKeywords: settings.prioritizeUserKeywords === true,
      ...(Array.isArray(settings.commands) ? { commands: settings.commands } : {}),
      ...(game ? { game } : {}),
      ...(statusWindow ? { statusWindow } : {}),
    };
  }

  const parsed = characterDraftSchema.safeParse(source);
  const notice = introMigrated ? { introMigrated: true } : {};
  if (parsed.success) return withScenario({ ...parsed.data, ...notice });
  // 항목별로 검증해 읽을 수 있는 값만 살린다.
  const recovered: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(characterDraftSchema.shape as Record<string, z.ZodType>)) {
    if (!(key in source)) continue;
    const parsedField = field.safeParse(source[key]);
    if (parsedField.success) recovered[key] = parsedField.data;
    else {
      // 투킷 한도로 줄기 전에 저장한 값은 버리지 않고 남겨 둔다(편집 화면이 한도 초과를 보여 주고 등록·저장 검사가 줄이게 한다).
      const legacy = LEGACY_RECOVERY[key]?.safeParse(source[key]);
      if (legacy?.success) recovered[key] = legacy.data;
    }
  }
  return withScenario({ ...base, description: intro.description, aiSummary: intro.aiSummary, ...(recovered as Partial<CharacterDraft>), ...notice });
}

function withScenario(draft: CharacterDraft): CharacterDraft {
  return draft.scenarios.length ? draft : { ...draft, scenarios: [emptyScenario(DEFAULT_SCENARIO_TITLE)] };
}

/**
 * 내 다른 캐릭터·스냅샷에서 가져온 내용에 새 항목 ID를 붙인다 (목록 key 충돌 방지).
 * 인물 카드의 얼굴(에셋 ID), 시작 설정의 등장인물·첫 대사 화자, 에셋의 인물 분류(인물 ID)는 새 ID로 다시 잇는다.
 */
export function withFreshIds(draft: CharacterDraft): CharacterDraft {
  const imageIds = new Map(draft.images.map((i) => [i.id, newDraftId()]));
  const castIds = new Map(draft.cast.map((m) => [m.id, newDraftId()]));
  return {
    ...draft,
    // 인물로 분류한 에셋도 새 인물 ID로 다시 잇는다 (캐릭터 본인 분류는 그대로, 명단에 없는 인물은 미분류로).
    images: draft.images.map((i) => {
      const { castId, ...rest } = i;
      const owner = castId === MAIN_CAST_ID ? castId : castId ? castIds.get(castId) : undefined;
      return { ...rest, id: imageIds.get(i.id) ?? newDraftId(), ...(owner ? { castId: owner } : {}) };
    }),
    scenarios: draft.scenarios.map((s) => {
      const { castIds: present, firstSpeakerId: speaker, ...rest } = s;
      const kept = (present ?? []).flatMap((id) => castIds.get(id) ?? []);
      return {
        ...rest,
        id: newDraftId(),
        ...(kept.length ? { castIds: kept } : {}),
        ...(speaker && castIds.has(speaker) ? { firstSpeakerId: castIds.get(speaker) } : {}),
      };
    }),
    keywordBooks: draft.keywordBooks.map((b) => ({ ...b, id: newDraftId() })),
    cast: draft.cast.map((m) => {
      const { imageId, ...rest } = m;
      return { ...rest, id: castIds.get(m.id) ?? newDraftId(), ...(imageId && imageIds.has(imageId) ? { imageId: imageIds.get(imageId) } : {}) };
    }),
  };
}

/*
 * 수정 등록의 '업데이트 버전 확인' (투킷). 공개 중인 캐릭터와 비교해 바뀐 항목을 보여 주고 기록한다.
 */
export const UPDATE_FIELD_LABELS = {
  name: "캐릭터 이름",
  tagline: "한 줄 소개",
  description: "작품 소개",
  aiSummary: "AI용 인물 요약",
  image: "대표 이미지",
  coverImage: "썸네일",
  systemPrompt: "캐릭터 상세 프롬프트",
  details: "상세 정보",
  game: "채팅 게임 설정",
  statusWindow: "고정 상태창",
  cast: "등장인물",
  emotionImages: "캐릭터 에셋",
  initialTitle: "시작 설정 이름",
  initialStart: "시작 날짜·장소",
  initialAction: "첫 상황",
  initialMessage: "첫 대사",
  playGuide: "플레이 가이드",
  recommendedPersonas: "추천 페르소나",
  replySuggestions: "추천 답변",
  initialCast: "시작 장면 등장인물",
  startingScenarios: "추가 시작 설정",
  keywordBooks: "로어북",
  creatorKeywordBookLimit: "로어북 적용 개수",
  systemTemplate: "시스템 템플릿",
  world: "세계관 연결",
  exclusive: "아른 온리",
  visibility: "캐릭터 공개 여부",
  isAdult: "이용 대상 설정",
  category: "카테고리",
  tags: "해시태그",
  recommendedModel: "권장 모델",
  modelConfig: "권장 최대 출력량",
  commands: "단축어",
} as const;
export type UpdateField = keyof typeof UPDATE_FIELD_LABELS;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 두 초안 사이에 바뀐 항목 (UPDATE_FIELD_LABELS 순서) */
export function changedFields(before: CharacterDraft, after: CharacterDraft): UpdateField[] {
  const [b0, a0] = [before.scenarios[0], after.scenarios[0]];
  const checks: Record<UpdateField, boolean> = {
    name: before.name !== after.name,
    tagline: before.tagline !== after.tagline,
    description: before.description !== after.description || before.introFormat !== after.introFormat,
    aiSummary: before.aiSummary !== after.aiSummary,
    // 대표 이미지의 대화방 얼굴 위치만 바꿔도 수정 등록할 수 있게 같은 항목으로 본다 (에셋은 아래 slice 비교에 들어간다).
    image: before.images[0]?.url !== after.images[0]?.url || !sameFace(before.images[0]?.face, after.images[0]?.face),
    coverImage: before.coverImage !== after.coverImage,
    systemPrompt: before.systemPrompt !== after.systemPrompt,
    details: !same(before.details, after.details),
    game: !same(before.chatSettings.game, after.chatSettings.game),
    statusWindow: !same(storedStatusWindow(before.chatSettings.statusWindow) ?? null, storedStatusWindow(after.chatSettings.statusWindow) ?? null),
    cast: !same(before.cast, after.cast),
    emotionImages: !same(before.images.slice(1), after.images.slice(1)),
    initialTitle: b0?.title !== a0?.title,
    initialStart: (b0?.date ?? "") !== (a0?.date ?? "") || (b0?.location ?? "") !== (a0?.location ?? ""),
    initialAction: b0?.situation !== a0?.situation,
    initialMessage: b0?.firstMessage !== a0?.firstMessage,
    recommendedPersonas: !same(b0?.recommendedPersonas ?? [], a0?.recommendedPersonas ?? []),
    playGuide: b0?.playGuide !== a0?.playGuide,
    replySuggestions: !same(b0?.replySuggestions.filter(Boolean), a0?.replySuggestions.filter(Boolean)),
    initialCast: !same([b0?.castIds ?? [], b0?.firstSpeakerId ?? ""], [a0?.castIds ?? [], a0?.firstSpeakerId ?? ""]),
    startingScenarios: !same(before.scenarios.slice(1), after.scenarios.slice(1)),
    keywordBooks: !same(before.keywordBooks, after.keywordBooks) || Boolean(before.chatSettings.prioritizeUserKeywords) !== Boolean(after.chatSettings.prioritizeUserKeywords),
    creatorKeywordBookLimit: before.chatSettings.lorebookMax !== after.chatSettings.lorebookMax,
    systemTemplate: before.systemTemplate !== after.systemTemplate,
    world: (before.worldId ?? null) !== (after.worldId ?? null),
    exclusive: before.isExclusive !== after.isExclusive,
    visibility: before.visibility !== after.visibility,
    isAdult: before.isAdult !== after.isAdult,
    category: before.categoryId !== after.categoryId,
    tags: !same(before.tags, after.tags),
    recommendedModel: before.recommendedModel !== after.recommendedModel,
    modelConfig: !same(before.chatSettings.modelConfig, after.chatSettings.modelConfig),
    commands: !same(before.chatSettings.commands ?? [], after.chatSettings.commands ?? []),
  };
  return (Object.keys(UPDATE_FIELD_LABELS) as UpdateField[]).filter((k) => checks[k]);
}

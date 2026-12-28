import { z } from "zod";
import { CONDITION_MAX, patchAffinity } from "@/components/character-editor/simple-draft";
import { MAIN_CAST_ID } from "@/lib/cast-assets";
import { IMAGE_CODE_MAX, IMAGE_CODE_RE } from "@/lib/chat-markdown";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_IMAGES_MAX, CHARACTER_PROMPT_MAX, CHARACTER_TAGS_MAX } from "@/lib/config";
import { characterDraftSchema, DRAFT_LIMITS, emptyDraft, emptyScenario, type CharacterDraft } from "./character";
import { statusWindowSchema } from "./status-window";

const prefix = "/files/mobile-cover/";
export const mobileCoverUrl = (id: string) => prefix + id + ".webp";
export function mobileCoverId(url: string | undefined) {
  const parsed = z.uuid().safeParse(url?.slice(prefix.length, -5));
  return parsed.success && mobileCoverUrl(parsed.data) === url ? parsed.data : null;
}

// 웹 편집기와 필드별 상한·정규화를 공유한다. 앱은 파일 주소 대신 검사된 업로드 ID만 받는다.
const fields = characterDraftSchema.shape;
const chat = fields.chatSettings.unwrap().shape;
const face = fields.images.element.shape.face.unwrap().strict().optional();
const ref = z.uuid().toLowerCase();
const asset = z.strictObject({
  id: z.string().trim().min(1).max(64),
  coverId: ref,
  code: z.string().trim().min(1).max(IMAGE_CODE_MAX).regex(IMAGE_CODE_RE),
  emotion: fields.images.element.shape.emotion,
  castId: fields.images.element.shape.castId,
  face,
});
const itemId = /^[A-Za-z0-9_-]{1,64}$/;
const uniqueIds = (entries: { id: string }[]) =>
  entries.every(entry => itemId.test(entry.id)) && new Set(entries.map(entry => entry.id)).size === entries.length;

export const mobileStudioData = z.strictObject({
  coverId: ref.optional(),
  coverFace: face,
  assets: z.array(asset).max(CHARACTER_IMAGES_MAX - 1).optional(),
  name: fields.name,
  description: z.string().trim().max(CHARACTER_DESCRIPTION_MAX),
  systemPrompt: fields.systemPrompt.max(CHARACTER_PROMPT_MAX),
  // V1의 세 필드는 첫 장면을 가리킨다. 구버전 요청에 장면 배열이 없어도 기존 장면은 유지한다.
  title: fields.scenarios.element.shape.title,
  situation: fields.scenarios.element.shape.situation,
  firstMessage: fields.scenarios.element.shape.firstMessage,
  tags: z.array(z.string().trim().min(1).max(DRAFT_LIMITS.tag)).max(CHARACTER_TAGS_MAX),
  categoryId: z.string().min(1).max(64),
  recommendedModel: z.string().min(1).max(100),
  scenarios: fields.scenarios.min(1).optional(),
  keywordBooks: fields.keywordBooks.optional(),
  cast: fields.cast.unwrap().optional(),
  details: fields.details.strict().optional(),
  tagline: fields.tagline.unwrap().optional(),
  aiSummary: fields.aiSummary.optional(),
  systemTemplate: fields.systemTemplate.unwrap().optional(),
  nonCommercial: z.boolean().optional(),
  lorebookMax: chat.lorebookMax,
  prioritizeUserKeywords: chat.prioritizeUserKeywords,
  commands: chat.commands,
  modelConfig: chat.modelConfig,
  game: chat.game,
  affinity: z.strictObject({
    enabled: z.boolean(),
    initial: z.int().min(0).max(100),
    condition: z.string().trim().max(CONDITION_MAX),
  }).optional(),
  statusWindow: statusWindowSchema.in.strict().pipe(statusWindowSchema).optional(),
}).superRefine((input, ctx) => {
  const bad = (path: string) => ctx.addIssue({ code: "custom", path: [path], message: "작품 설정을 확인해 주세요" });
  if ([input.game, input.affinity, input.statusWindow].filter(Boolean).length > 1) bad("statusWindow");
  if (input.statusWindow?.template || input.statusWindow?.buttons?.length) bad("statusWindow");
  if (input.commands?.some(c => c.format === "custom" || c.template)) bad("commands");
  const { scenarios = [], assets = [], cast = [], commands = [], keywordBooks = [] } = input;
  for (const [key, entries] of Object.entries({ scenarios, cast, commands, keywordBooks, assets })) {
    if (!uniqueIds(entries)) bad(key);
  }
  if (scenarios[0] && (scenarios[0].title !== input.title || scenarios[0].situation !== input.situation ||
    scenarios[0].firstMessage !== input.firstMessage)) bad("scenarios");

  const actors = new Set(cast.map(m => m.id));
  for (const { castIds = [], firstSpeakerId } of scenarios) {
    if (new Set(castIds).size !== castIds.length || castIds.some(id => !actors.has(id)) ||
      (firstSpeakerId && !actors.has(firstSpeakerId))) bad("scenarios");
  }
  if (!input.coverId && (input.coverFace || assets.length)) bad("coverId");
  const imageIds = new Set(input.coverId ? ["cover"] : []);
  const uploads = new Set([input.coverId]);
  const codes = new Set(["cover"]);
  for (const image of assets) {
    if (uploads.has(image.coverId) || codes.has(image.code.toLowerCase()) || imageIds.has(image.id)) bad("assets");
    if (image.castId && image.castId !== MAIN_CAST_ID && !actors.has(image.castId)) bad("assets");
    imageIds.add(image.id);
    uploads.add(image.coverId);
    codes.add(image.code.toLowerCase());
  }
  if (cast.some(m => m.imageId && !imageIds.has(m.imageId))) bad("cast");
});

export type StudioData = z.infer<typeof mobileStudioData>;

/** 전용 문서와 서버가 같은 초안을 재구성한다. 서버에서 사용할 때는 반드시 소유권과 등급을 따로 확인한다. */
export function mobileStudioDraft(input: StudioData, legacySceneId = "opening"): CharacterDraft {
  const base = emptyDraft();
  const { name, description, systemPrompt, categoryId, recommendedModel, tags, title, situation, firstMessage } = input;
  const { coverId, coverFace, game, statusWindow, affinity, commands, modelConfig, lorebookMax, prioritizeUserKeywords } = input;
  const settings = {
    ...base.chatSettings,
    ...(modelConfig && { modelConfig }), ...(commands && { commands }),
    ...(lorebookMax !== undefined && { lorebookMax }),
    ...(prioritizeUserKeywords !== undefined && { prioritizeUserKeywords }),
    ...(game && { game }), ...(statusWindow && { statusWindow }),
  };
  return {
    ...base,
    name, description, systemPrompt, categoryId, recommendedModel, tags,
    systemTemplate: game ? "simulation" : input.systemTemplate ?? base.systemTemplate,
    details: input.details ?? {}, tagline: input.tagline ?? "", aiSummary: input.aiSummary ?? "",
    cast: input.cast ?? [], keywordBooks: input.keywordBooks ?? [],
    scenarios: input.scenarios ?? [{ ...emptyScenario(title), id: legacySceneId, situation, firstMessage }],
    chatSettings: affinity ? patchAffinity(settings, affinity) : settings,
    images: coverId ? [
      { id: "cover", code: "cover", emotion: "표지", url: mobileCoverUrl(coverId), ...(coverFace && { face: coverFace }) },
      ...(input.assets ?? []).map(({ coverId: ref, ...image }) => ({ ...image, url: mobileCoverUrl(ref) })),
    ] : [],
  };
}

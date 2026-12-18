import "server-only";
import { webAiGuard } from "@/lib/mobile/web-ai";
import { and, asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { db } from "@/db";
import { imageGenerations, imageModels, type CharacterDetails, type ImageModel } from "@/db/schema";
import { embedAiImageMetadata } from "@/lib/ai-image-metadata";
import { adultTagModelId, adultUtilityModelId, isMockMode, utilityModel, utilityModelId } from "@/lib/ai/provider";
import { failureNote, generateTextWithUsage, recordUsage, type UsageScope } from "@/lib/ai/usage";
import { editImage, generateImage, PIXEL_SIZES, VeniceMediaError, type GeneratedImage, type ImageRequest } from "@/lib/ai/venice-media";
import { checkBadges } from "@/lib/badges";
import { POINT_NAME } from "@/lib/config";
import { IMAGE_MAX_COUNT, imageStylePrompt, normalizeImageStyle } from "@/lib/image-styles";
import { getWallet, InsufficientPointsError, kstDay, partialSpend, refundPoints, spendPoints } from "@/lib/points";
import { releaseRateLimit, rateLimit } from "@/lib/rate-limit";
import { getAdultContentLevel, getSetting } from "@/lib/settings";
import { storage } from "@/lib/storage";

/*
 * AI 이미지 생성 공통 로직 (AI 이미지 화면·캐릭터 제작·대화 중 장면 이미지).
 * 충전한(유료) 드립만 먼저 차감하고(무료로 지급한 보너스 드립으로는 만들 수 없다), 실패한 장수만큼 충전 드립으로 돌려준다.
 * 저장하는 파일마다 'AI 생성' 메타데이터를 넣는다(lib/ai-image-metadata.ts). 그림 위 워터마크는 찍지 않는다.
 */

export { IMAGE_MAX_COUNT };

export const IMAGE_ASPECT_LABELS: Record<string, string> = {
  "1:1": "정사각형 1:1",
  "4:3": "가로 4:3",
  "3:4": "세로 3:4",
  "2:3": "세로 2:3",
  "9:16": "세로 9:16",
  "16:9": "가로 16:9",
};

/** Venice가 그 비율을 그리지 못하는 모델에서 대신 그린 뒤 가운데를 잘라 낼 비율 (GPT Image 2.5는 4:3이 없다) */
const CROP_SOURCE: Record<string, string> = { "4:3": "3:2" };

/**
 * AI 이미지 화면의 생성 방식 (2026-11 투킷식, 사용자 결정).
 * 프로: 프롬프트·스타일로 GPT Image 2.5 Flare medium(장당 $0.04 약 56원, 실측 1장 15~21초)으로 그리고 장당 130드립 고정.
 * 레퍼런스 이미지는 같은 계열 편집 모델로 그린다. 편집 API는 quality를 받지 않아 high($0.08 약 112원, 실측 25초)로 청구되지만
 * 인물·그림체 유지가 가장 좋아 같은 가격으로 둔다(사용자 결정, 레퍼런스 장은 이익이 거의 없다). 모델·가격은 관리자 이미지 모델 목록과 따로 둔다.
 * 일반: 키워드만으로 켜진 일반 모델 중 가장 싼 모델로 1장 그리고 그 모델 가격만큼 차감한다.
 */
export const PRO_IMAGE = {
  model: {
    id: "gpt-image-2-5-flare",
    name: "GPT Image 2.5",
    sizing: "aspect",
    aspectRatios: ["1:1", "3:2", "16:9", "9:16", "2:3", "3:4", "4:5"],
    allowsAdult: false,
  },
  editModel: "gpt-image-2-5-flare-edit",
  quality: "medium",
  cost: 130,
} as const;

export type ImageTier = "pro" | "normal";

/** 생성 기록에서 프로 생성으로 그린 장인지 (레퍼런스 편집 포함) */
export function isProImageModel(modelId: string) {
  return modelId === PRO_IMAGE.model.id || modelId === PRO_IMAGE.editModel;
}

export type ImageModelSpec = Pick<ImageModel, "id" | "name" | "cost" | "aspectRatios" | "allowsAdult"> & { sizing: string };

/**
 * 생성 방식별 모델과 장당 차감액. 성인 이미지(노골적 수위에서 성인 인증 사용자가 켠 경우)는 켜진 성인 전용 모델로 그린다.
 * 그릴 모델이 없으면 null.
 */
export async function resolveTierModel(
  tier: ImageTier,
  adult = false,
): Promise<{ model: ImageModelSpec; cost: number; quality?: string } | null> {
  if (adult) {
    const [model] = await db
      .select()
      .from(imageModels)
      .where(and(eq(imageModels.enabled, true), eq(imageModels.allowsAdult, true)))
      .orderBy(asc(imageModels.sortOrder));
    return model ? { model, cost: tier === "pro" ? PRO_IMAGE.cost : model.cost } : null;
  }
  if (tier === "pro") {
    const model = { ...PRO_IMAGE.model, aspectRatios: [...PRO_IMAGE.model.aspectRatios], cost: PRO_IMAGE.cost };
    return { model, cost: PRO_IMAGE.cost, quality: PRO_IMAGE.quality };
  }
  const [model] = await db
    .select()
    .from(imageModels)
    .where(and(eq(imageModels.enabled, true), eq(imageModels.allowsAdult, false)))
    .orderBy(asc(imageModels.cost), asc(imageModels.sortOrder));
  return model ? { model, cost: model.cost } : null;
}

/** 상점 차감 안내·AI 이미지 화면에 보여 줄 생성 방식별 장당 가격 (일반 생성 모델이 없으면 null) */
export async function imageTierPrices() {
  const normal = await resolveTierModel("normal");
  return { pro: PRO_IMAGE.cost, normal: normal?.cost ?? null };
}

/**
 * 모델이 그 비율을 그리는 방법: 그대로 그리거나(crop: null), 비슷한 비율로 그려 가운데를 자른다. 그릴 수 없으면 null.
 * 픽셀 크기로 그리는 모델은 Venice가 받는 크기표의 모든 비율을 그린다.
 */
export function drawAspect(model: { sizing: string; aspectRatios: string[] }, ratio: string): { request: string; crop: string | null } | null {
  if (model.sizing === "pixel") return Object.hasOwn(PIXEL_SIZES, ratio) ? { request: ratio, crop: null } : null;
  if (model.aspectRatios.includes(ratio)) return { request: ratio, crop: null };
  const source = CROP_SOURCE[ratio];
  return source && model.aspectRatios.includes(source) ? { request: source, crop: ratio } : null;
}

/** 그린 이미지의 가운데를 잘라 비율을 맞춘다 (모의 SVG는 그대로 둔다). */
async function cropToAspect(image: GeneratedImage, ratio: string): Promise<GeneratedImage> {
  if (image.contentType === "image/svg+xml") return image;
  const [w, h] = ratio.split(":").map(Number);
  const source = sharp(image.bytes);
  const { width = 0, height = 0 } = await source.metadata();
  if (!width || !height || !w || !h) return image;
  const cropWidth = Math.min(width, Math.round((height * w) / h));
  const cropHeight = Math.min(height, Math.round((width * h) / w));
  const bytes = await source
    .extract({ left: Math.floor((width - cropWidth) / 2), top: Math.floor((height - cropHeight) / 2), width: cropWidth, height: cropHeight })
    .webp({ quality: 90 })
    .toBuffer();
  return { ...image, bytes: new Uint8Array(bytes), contentType: "image/webp" };
}

const DEFAULT_NEGATIVE = "lowres, bad anatomy, extra fingers, watermark, text, signature, blurry, deformed";
/** 성인 이미지 요청에서 막는 미성년 관련 표현 */
const MINOR_TERMS = /(초등|중학생|고등학생|미성년|아동|어린이|유아|소녀\s*아이|child|kid|loli|shota|teen|underage|minor|schoolgirl)/i;
/** 노출이 허용되는 성인 이미지에 항상 붙이는 부정 프롬프트 (미성년으로 보이는 그림 방지) */
const ADULT_NEGATIVE = "child, loli, shota, underage, teen, childlike body, young-looking face, school uniform";
/** 성인 장면 모드에서 더하는 부정 프롬프트 (모자이크·가림 처리 없이 그리게 한다) */
const EXPLICIT_NEGATIVE = "censored, mosaic censoring, bar censor, blurred genitals";

/**
 * 태그 프롬프트 모델. Illustrious(SDXL·Danbooru 학습) 계열은 문장보다 쉼표로 나열한 Danbooru 태그와 품질 태그를 따른다.
 * 실측(2026-10, wai-Illustrious): 자연어 프롬프트로는 인원·눈 색이 틀리고 납작하게 그려지고, 태그·품질 태그·cfg 6·28스텝이면
 * 성인 애니 그림체가 산다. 목록에 없는 모델은 자연어 프롬프트와 Venice 기본 생성 설정을 쓴다.
 */
const TAG_PROMPT_MODELS: Record<string, { quality: string; negative: string; cfgScale: number; steps: number }> = {
  "wai-Illustrious": {
    quality: "masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest",
    negative: "worst quality, low quality, bad quality, bad hands, extra digits, fewer digits, jpeg artifacts",
    cfgScale: 6,
    steps: 28,
  },
};

/** 태그 프롬프트 모델이면 품질 태그·생성 설정을, 아니면 null을 돌려준다. */
export function tagPromptModel(id: string) {
  return Object.hasOwn(TAG_PROMPT_MODELS, id) ? TAG_PROMPT_MODELS[id] : null;
}

/**
 * 성인 장면 이미지를 그리면 안 되는 캐릭터인지. 성인 캐릭터로 등록됐어도 나이·설정에 미성년 표현이 있거나
 * 나이가 만 19세 미만으로 적혀 있으면 노골적 장면을 그리지 않는다 (오탐은 일반 장면 규칙으로 돌아갈 뿐이다).
 */
export function looksUnderage(character: { description: string; aiSummary?: string | null; systemPrompt?: string; details: CharacterDetails }) {
  const { age = "", job = "", appearance = "" } = character.details;
  if (MINOR_TERMS.test([age, job, appearance, character.description, character.aiSummary, character.systemPrompt ?? ""].join("\n"))) return true;
  const years = age.match(/\d+/)?.[0];
  return years !== undefined && Number(years) < 19;
}

/**
 * 켜진 이미지 모델 중 요청한 모델 → 기본 모델 → 성인 전용이 아닌 첫 모델 순으로 고른다.
 * adultModels가 false면 성인 전용 모델을 후보에서 빼, 기본 모델이 성인 전용이어도 일반 모델로 돌아간다.
 */
export async function resolveImageModel(id?: string | null, opts: { adultModels?: boolean } = {}) {
  const rows = (await db.select().from(imageModels).where(eq(imageModels.enabled, true)).orderBy(asc(imageModels.sortOrder))).filter(
    (m) => opts.adultModels !== false || !m.allowsAdult,
  );
  return rows.find((m) => m.id === id) ?? rows.find((m) => m.isDefault) ?? rows.find((m) => !m.allowsAdult) ?? null;
}

export class ImageGenerationError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export type GenerateImagesInput = {
  userId: string;
  modelId?: string | null;
  /** 모델을 직접 정한다 (AI 이미지 화면의 생성 방식, resolveTierModel). 없으면 modelId로 관리자 이미지 모델에서 고른다 */
  model?: ImageModelSpec;
  /** 품질별 가격이 있는 생성 모델의 품질. 편집 API는 quality를 받지 않아(실측 2026-11-02 GPT Image 2.5 편집 400) 참조 편집은 기본(high)으로 그린다 */
  quality?: string;
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  count?: number;
  style?: string;
  characterId?: string | null;
  roomId?: string | null;
  messageId?: string | null;
  /** 성인 인증 + 성인 캐릭터일 때만 true. 세이프 모드는 성인 콘텐츠 수위가 노골적일 때만 끈다 */
  allowAdult?: boolean;
  /** 장당 차감액 (기본은 모델 가격). 참조 편집 정가·자동 생성 할인가처럼 모델 가격과 다를 때 넘긴다 */
  cost?: number;
  description?: string;
  /** 참조 편집: 등록된 캐릭터 그림을 넣어 같은 인물로 그린다 (renderWithReference) */
  reference?: { image: Uint8Array; models: string[] };
  /** 성인 장면 모드 (노골적 수위의 성인 이미지일 때만 의미가 있다): 가림 처리 없이 그리게 한다 */
  explicit?: boolean;
};

/** 하루 생성 한도 카운터 키. 생성 기록을 지워도 한도가 돌아오지 않도록 별도 카운터로 센다. */
const imageQuotaKey = (userId: string) => `images:${userId}:${kstDay()}`;

/**
 * Venice 이미지 생성 요청. 태그 프롬프트 모델이면 품질 태그를 맨 앞에 두고(앞쪽 태그일수록 강하게 반영된다)
 * 품질 부정 태그와 cfg·스텝을 더한다.
 * adult는 성인 대화·성인 이미지(미성년 방지 부정 프롬프트), uncensored는 세이프 모드를 끄는 노골적 수위의 성인 이미지다.
 */
export function imageRequest(
  model: Pick<ImageModel, "id" | "sizing">,
  input: {
    prompt: string;
    style?: string;
    negativePrompt?: string;
    aspectRatio: string;
    adult: boolean;
    uncensored: boolean;
    explicit?: boolean;
  },
): ImageRequest {
  const tags = tagPromptModel(model.id);
  return {
    model: model.id,
    prompt: [tags?.quality, input.style, input.prompt].filter(Boolean).join(", "),
    negativePrompt: [
      DEFAULT_NEGATIVE,
      tags?.negative,
      input.adult ? ADULT_NEGATIVE : "",
      input.uncensored && input.explicit ? EXPLICIT_NEGATIVE : "",
      input.negativePrompt,
    ]
      .filter(Boolean)
      .join(", "),
    sizing: model.sizing === "pixel" ? "pixel" : "aspect",
    aspectRatio: input.aspectRatio,
    safeMode: !input.uncensored,
    cfgScale: tags?.cfgScale,
    steps: tags?.steps,
  };
}

/** 이미지를 만들어 저장하고 기록을 남긴다. 성공한 이미지 목록과 잔액을 돌려준다. */
export async function generateImages(input: GenerateImagesInput) {
  const prompt = input.prompt.trim();
  if (!prompt) throw new ImageGenerationError("프롬프트를 입력하세요");
  const model = input.model ?? (await resolveImageModel(input.modelId));
  if (!model) throw new ImageGenerationError("사용할 수 있는 이미지 모델이 없어요", 503);
  const adult = Boolean(input.allowAdult);
  // 세이프 모드는 노골적 수위의 성인 이미지에서만 끈다. 일반 수위면 성인 대화의 이미지도 노출을 가리고 성인 전용 모델을 쓰지 않는다.
  const uncensored = adult && (await getAdultContentLevel()) === "explicit";
  if (model.allowsAdult && !uncensored) {
    throw new ImageGenerationError(adult ? "지금은 성인 전용 이미지 모델을 쓸 수 없어요" : "성인 인증 사용자만 쓸 수 있는 모델이에요", 403);
  }
  if (adult && MINOR_TERMS.test(prompt)) {
    throw new ImageGenerationError("미성년자로 보일 수 있는 표현은 성인 이미지에 쓸 수 없어요", 422, "POLICY");
  }
  // 모델이 그 비율을 못 그리면 비슷한 비율로 그려 자르고(4:3), 그것도 안 되면 모델의 첫 비율로 그린다.
  const aspect = drawAspect(model, input.aspectRatio ?? "") ?? drawAspect(model, model.aspectRatios[0] ?? "1:1") ?? { request: "1:1", crop: null };
  const aspectRatio = aspect.crop ?? aspect.request;
  const total = Math.min(Math.max(Math.trunc(input.count ?? 1), 1), IMAGE_MAX_COUNT);

  const limit = await getSetting("imageDailyLimit");
  const quotaKey = imageQuotaKey(input.userId);
  // 확인과 증가가 한 문장이라 동시 요청도 한도를 넘지 못한다. 거절·실패한 몫은 돌려준다.
  if (!(await rateLimit(quotaKey, limit, 90_000, total))) {
    await releaseRateLimit(quotaKey, total);
    throw new ImageGenerationError(`이미지는 하루 ${limit}장까지 만들 수 있어요`, 429, "DAILY_LIMIT");
  }

  const unit = Math.max(0, Math.round(input.cost ?? model.cost));
  let spent;
  try {
    spent = await spendPoints(input.userId, unit * total, "image", input.description ?? `AI 이미지 ${total}장 · ${model.name}`, {
      paidOnly: true,
      sceneImage: Boolean(input.roomId),
    });
  } catch (err) {
    await releaseRateLimit(quotaKey, total);
    if (err instanceof InsufficientPointsError) {
      throw new ImageGenerationError(
        `충전한 ${POINT_NAME}이 부족해요 (필요 ${err.required.toLocaleString()}, 보유 ${err.balance.toLocaleString()}${POINT_NAME}). 보너스 ${POINT_NAME}으로는 이미지를 만들 수 없어요`,
        402,
        "PAID_ONLY",
      );
    }
    throw err;
  }

  const usageScope = { userId: input.userId, roomId: input.roomId, characterId: input.characterId, messageId: input.messageId };
  // 기록·라이브러리에는 사용자가 쓴 프롬프트를 남기고, 이미지 모델에는 한글을 옮긴 프롬프트를 넣는다.
  // 번역도 원가가 들어 결제가 끝난 요청만 옮기고, 옮긴 뒤 거절한 요청은 하루 한도를 돌려주지 않는다(반복 번역 비용 방지).
  const modelPrompt = await imageModelPrompt(prompt, { tags: Boolean(tagPromptModel(model.id)), uncensored, usage: usageScope });
  if (adult && modelPrompt !== prompt && MINOR_TERMS.test(modelPrompt)) {
    if (spent.paid + spent.bonus > 0) await refundPoints(input.userId, spent, "이미지 생성 거절 환불");
    throw new ImageGenerationError("미성년자로 보일 수 있는 표현은 성인 이미지에 쓸 수 없어요", 422, "POLICY");
  }

  const style = normalizeImageStyle(input.style ?? "") ?? "";
  const request = imageRequest(model, {
    prompt: modelPrompt,
    style: imageStylePrompt(style),
    negativePrompt: input.negativePrompt,
    aspectRatio: aspect.request,
    adult,
    uncensored,
    explicit: input.explicit,
  });

  const batchId = crypto.randomUUID();
  const results: { id: string; url: string }[] = [];
  let lastError: unknown = null;
  // 원가 기록: 시도마다 1건. 실패한 시도는 바로, 저장까지 마친 장은 환불을 정한 뒤 차감액과 함께 남긴다.
  const succeeded: { kind: "image" | "image_edit"; modelId: string; note: string }[] = [];
  // 원가는 보낸 품질로 계산한다. 참조 편집에는 품질을 보내지 않는다.
  const qualityOf = (kind: "image" | "image_edit") => (kind === "image" ? input.quality : undefined);
  const attempt = <T>(kind: "image" | "image_edit", modelId: string, run: Promise<T>) =>
    run.catch(async (err: unknown) => {
      const billed = err instanceof VeniceMediaError && err.billed;
      await recordUsage({ ...usageScope, kind, modelId, quality: qualityOf(kind), units: 1, ok: false, billed, note: failureNote(err) });
      throw err;
    });
  for (let i = 0; i < total; i++) {
    let produced: { kind: "image" | "image_edit"; modelId: string } | null = null;
    try {
      const generate = (timeoutMs?: number) => attempt("image", model.id, generateImage({ ...request, quality: input.quality, timeoutMs }, webAiGuard(usageScope, "image", model.id)));
      const reference = input.reference;
      const drawn = reference?.models.length
        ? await renderWithReference(
            reference.models,
            (editModel, timeoutMs) =>
              attempt(
                "image_edit",
                editModel,
                editImage({
                  model: editModel,
                  prompt: referencePrompt(modelPrompt),
                  image: reference.image,
                  aspectRatio: aspect.request,
                  safeMode: !uncensored,
                  timeoutMs,
                }, webAiGuard(usageScope, "image", editModel)),
              ),
            generate,
          )
        : { ...(await generate()), model: null };
      produced = drawn.model ? { kind: "image_edit", modelId: drawn.model } : { kind: "image", modelId: model.id };
      const image = aspect.crop ? { ...(await cropToAspect(drawn, aspect.crop)), model: drawn.model } : drawn;
      const ext = image.contentType === "image/svg+xml" ? "svg" : "webp";
      // 저장하는 파일에 'AI 생성' 메타데이터를 넣는다 (자르기까지 끝낸 마지막 바이트에, 그림은 그대로).
      const marked = embedAiImageMetadata(image.bytes);
      if (!marked) console.error(`[images] AI 생성 메타데이터를 넣지 못했어요 (${image.contentType}, ${image.bytes.length}바이트)`);
      const { url } = await storage().put(`gen/${input.userId}/${batchId}-${i}-${nanoid(6)}.${ext}`, marked ?? image.bytes, image.contentType);
      const [row] = await db
        .insert(imageGenerations)
        .values({
          userId: input.userId,
          characterId: input.characterId ?? null,
          roomId: input.roomId ?? null,
          messageId: input.messageId ?? null,
          batchId,
          prompt,
          negativePrompt: input.negativePrompt ?? "",
          modelId: image.model ?? model.id,
          aspectRatio,
          style,
          url,
          cost: unit,
          isAdult: adult,
        })
        .returning({ id: imageGenerations.id, url: imageGenerations.url });
      results.push(row);
      // 메타데이터를 넣지 못한 장은 원가 기록에 남겨 나중에 찾을 수 있게 한다 (모르는 형식·깨진 파일).
      succeeded.push({ ...produced, note: [image.blurred ? "blurred" : "", marked ? "" : "unmarked"].filter(Boolean).join(",") });
    } catch (err) {
      lastError = err;
      console.error("[images] generation failed", err);
      // Venice는 그렸지만 저장하지 못해 환불한 장
      if (produced) await recordUsage({ ...usageScope, ...produced, quality: qualityOf(produced.kind), units: 1, ok: false, note: "save_failed" });
      // 정책 위반·크레딧 부족은 나머지 장도 실패할 가능성이 높아 멈춘다.
      if (err instanceof VeniceMediaError && [402, 422].includes(err.status)) break;
    }
  }

  const failed = total - results.length;
  if (failed > 0) await releaseRateLimit(quotaKey, failed);
  let balance = spent.balance;
  let refundPaid = 0;
  if (failed > 0 && unit > 0) {
    // 실패한 몫은 차감한 묶음에 되돌린다(충전·개발용 드립의 종류가 바뀌지 않게, 나중에 쓴 묶음부터).
    const refund = failed === total ? spent : partialSpend(spent, unit * failed);
    refundPaid = refund.paid;
    balance = await refundPoints(input.userId, refund, `이미지 생성 실패 환불 ${failed}장`);
  }
  // 남은 유료 드립을 성공한 장에 정수로 나눠 합계가 실제 유료 차감과 같게 한다.
  const keptPaid = spent.paid - refundPaid;
  for (const [i, s] of succeeded.entries()) {
    const paidDrips = Math.floor((keptPaid * (i + 1)) / succeeded.length) - Math.floor((keptPaid * i) / succeeded.length);
    await recordUsage({ ...usageScope, ...s, quality: qualityOf(s.kind), units: 1, chargedDrips: unit, paidDrips });
  }
  if (!results.length) {
    const message = lastError instanceof VeniceMediaError ? lastError.message : "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
    throw new ImageGenerationError(message, 502, "GENERATION_FAILED");
  }
  await checkBadges(input.userId, "image");
  const { imageUsable: paidBalance } = await getWallet(input.userId);
  return { batchId, images: results, balance, paidBalance, unitCost: unit, failed, model: { id: model.id, name: model.name }, aspectRatio };
}

/** 참조 편집 프롬프트: 참조 그림의 인물·화풍은 그대로 두고 장면만 바꾸게 한다. */
export function referencePrompt(scene: string) {
  return [
    "Keep the exact same character as the reference image: identical face, hairstyle, hair and eye color, body type and art style. The character is an adult.",
    `Draw a new illustration of this character: ${scene}`,
    "Change the pose, expression and background to fit this scene, and keep the outfit unless the scene describes different clothes.",
    "No text, no letters, no logo, no watermark.",
  ].join(" ");
}

/** 참조 편집·폴백 전체에 쓰는 시간. 라우트 maxDuration(300초) 안에서 끝나야 실패 환불까지 마칠 수 있다. */
const REFERENCE_BUDGET_MS = 240_000;

/**
 * 참조 편집 모델을 순서대로 시도한다 (model: 그린 편집 모델, 텍스트로 그렸으면 null). 검열(422)이나 오류면 다음 모델로 넘기고,
 * 모두 검열이면 그 오류를 던지며, 검열이 아닌 실패가 섞여 있으면 참조 없이 텍스트만으로 그린다.
 * 크레딧 부족(402)은 다른 모델도 실패하므로 바로 던진다.
 */
export async function renderWithReference(
  models: string[],
  edit: (model: string, timeoutMs: number) => Promise<GeneratedImage>,
  generate: (timeoutMs: number) => Promise<GeneratedImage>,
  budgetMs = REFERENCE_BUDGET_MS,
): Promise<GeneratedImage & { model: string | null }> {
  const deadline = Date.now() + budgetMs;
  const remaining = () => deadline - Date.now();
  let censored: VeniceMediaError | null = null;
  let otherFailure = false;
  for (const model of models) {
    // 남은 시간이 짧으면 편집을 더 시도하지 않고 텍스트 생성 몫을 남긴다.
    if (remaining() < 60_000) break;
    try {
      return { ...(await edit(model, Math.min(150_000, remaining() - 40_000))), model };
    } catch (err) {
      if (err instanceof VeniceMediaError && err.status === 402) throw err;
      if (err instanceof VeniceMediaError && err.status === 422) censored = err;
      else otherFailure = true;
      console.error(`[images] ${model} 참조 편집 실패`, err);
    }
  }
  if (censored && !otherFailure) throw censored;
  if (remaining() < 15_000) throw new VeniceMediaError("이미지를 만들지 못했어요", 504);
  return { ...(await generate(Math.min(110_000, remaining()))), model: null };
}

/**
 * 성인 장면 프롬프트 작성 지시. 노출·성행위를 돌려 쓰지 않되, 모든 인물을 성인으로 그리고 이름·실존 인물은 쓰지 않는다.
 * 장면 이미지 모델(Qwen Image 등)은 자연어와 태그를 함께 이해하므로 둘을 섞어 쓴다.
 */
const EXPLICIT_PROMPT_INSTRUCTIONS = [
  "You write prompts for an uncensored anime illustration model on an adults-only (19+) platform.",
  "Output one English prompt (max 90 words) for a single illustration of the moment described in 'image moment' (if missing, the most intense moment of the scene).",
  "Describe in this order: how many people, the character's look from the facts (hair, eyes, body, outfit), exactly which clothes are on, open or off, pose and position, the sexual act if any, facial expression, camera angle, setting and lighting.",
  "When the moment is sexual, depict nudity, nipples, genitals, penetration and bodily fluids explicitly and anatomically, uncensored. Do not tone it down or replace it with suggestive wording.",
  "If the viewer's character takes part, show them as an adult from a first-person POV with their face out of frame.",
  "Every person is a consenting adult over 20 with a mature adult body; never depict minors, childlike bodies or school uniforms.",
  "Do not write any names and never depict real people. Output only the prompt.",
].join(" ");

/**
 * 태그 프롬프트 모델(tagPromptModel)용 공통 규칙. 품질 태그는 imageRequest가 붙인다.
 * 실측에서 장면에 없는 옷 상태(lifted skirt 등)를 지어내고 아이라이너·스타킹 같은 외모 태그를 빠뜨려 근거 없는 태그를 막고 외모 태그를 빠짐없이 쓰게 한다.
 */
const TAG_RULES = [
  "Output ONLY comma-separated lowercase Danbooru tags (25-45 tags): no sentences, no names, no quality tags.",
  "Order: people count (1girl, 1boy, solo, ...), every look tag the facts support (hair length, color and style, eye color, makeup, body type, outfit pieces, accessories), clothing state, pose, action, expression, gaze, camera (pov, from below, close-up, cowboy shot, full body), setting, lighting.",
  "Translate the Korean facts and the moment precisely: keep the moment's exact pose, action, expression intensity, props and setting, and never invent clothing states, poses, acts, expressions or props that are not described.",
  "One tag per attribute (one hair color, one eye color) and one framing tag (close-up, upper body, cowboy shot or full body); no contradicting tags.",
  "Every person is an adult over 20 (add mature female or mature male); never use tags for minors, childlike bodies or school uniforms, and never depict real people.",
].join(" ");

const TAG_PROMPT_INSTRUCTIONS = [
  "You write prompts for an Illustrious-XL anime illustration model trained on Danbooru tags.",
  "Write tags for a single illustration of one adult character's appearance, outfit, pose, expression and background (the moment in 'image moment' or the photo first, if given).",
  TAG_RULES,
].join(" ");

const EXPLICIT_TAG_INSTRUCTIONS = [
  "You write prompts for an uncensored Illustrious-XL anime model trained on Danbooru tags, on an adults-only (19+) platform.",
  "Write tags for a single illustration of the moment described in 'image moment' (if missing, the most intense moment of the scene).",
  "When the moment is sexual or nude, use the explicit Danbooru tags for nudity, genitals, the sex act and position, and bodily fluids, uncensored. Do not soften it.",
  "When it is not, keep the clothes exactly as described and add no nudity or sex tags.",
  "If the viewer's character takes part, add pov and keep them faceless (faceless male or faceless female, head out of frame).",
  TAG_RULES,
].join(" ");

/** 태그 수 상한. 모델이 비슷한 태그를 끝없이 늘어놓는 경우가 있어 앞쪽(인원·외모·행위)만 남긴다. */
const MAX_TAGS = 50;

/** 모델이 쓴 태그를 정리한다: 머리말·줄바꿈·번호·마침표를 걷어 내고 소문자로 바꿔 겹치는 태그를 빼고 상한까지만 남긴다. */
function normalizeTags(text: string) {
  const tags = text
    .replace(/^\s*tags?\s*:\s*/i, "")
    .split(/[,\n]/)
    .map((t) => t.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/[.\s]+$/, "").trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(tags)].slice(0, MAX_TAGS).join(", ");
}

/** 제작 화면(AI 이미지·캐릭터 대표 이미지)에서 사용자가 읽고 다듬을 한국어 프롬프트 작성 지시 */
const KOREAN_PROMPT_INSTRUCTIONS = [
  "너는 이미지 생성 모델에 넣을 프롬프트를 쓴다.",
  "성인 캐릭터 한 명의 외모(머리·눈·체형), 옷차림, 자세, 표정, 배경, 조명을 사진이 아닌 일러스트로 묘사하는 한국어 프롬프트 한 단락(250자 이내)을 쓴다.",
  // 성별을 빼먹으면 영어·태그로 옮길 때 성별을 추측해 다르게 그린다 (실측: 남성 캐릭터를 1girl로 옮김).
  "맨 앞에 인원과 성별을 밝힌다(예: '성인 남성 한 명,').",
  "주어진 정보가 영어여도 한국어로 쓰고 영어 단어를 섞지 않는다. 이름은 쓰지 않는다.",
  "미성년자나 실존 인물은 묘사하지 않는다. 설명이나 따옴표 없이 프롬프트만 출력한다.",
].join(" ");

const KOREAN_GENDER: Record<string, string> = { female: "여성", male: "남성" };

/**
 * 캐릭터 정보와 장면으로 이미지 생성용 프롬프트를 만든다.
 * 대화 장면 이미지는 이미지 모델에 바로 넣으므로 영어(또는 태그)로, 제작 화면은 사용자가 읽고 고치므로 한국어(korean)로 쓴다.
 */
export async function suggestImagePrompt(input: {
  name: string;
  description: string;
  details: CharacterDetails;
  scene?: string;
  /** 답변의 status photo 속성: 캐릭터가 보여 주는 사진 내용 (장면보다 우선) */
  photo?: string;
  keywords?: string[];
  gender?: string;
  /** 성인 장면 모드: 무검열 모델로 노출·성행위까지 그대로 묘사한다 (성인 인증 + 성인 캐릭터에서만) */
  explicit?: boolean;
  /** 답변 본문의 이미지 자리(<image scene/>)에 대화 모델이 적은 그 순간의 묘사 */
  moment?: string;
  /** 태그 프롬프트 모델(tagPromptModel)로 그린다: 문장 대신 Danbooru 태그로 쓴다 */
  tags?: boolean;
  /** 제작 화면에 보여 줄 한국어로 쓴다 (그릴 때 imageModelPrompt가 영어로 옮긴다). explicit·tags와 함께 쓰지 않는다 */
  korean?: boolean;
  /** 원가를 붙일 사용자·방·캐릭터·메시지 */
  usage?: UsageScope;
}) {
  const facts = [
    input.moment ? `image moment (depict exactly this): ${input.moment.slice(0, 600)}` : "",
    input.photo ? `photo the character is showing (depict this first): ${input.photo.slice(0, 300)}` : "",
    // 성인 장면에는 이름을 넘기지 않는다. 실존 인물 이름을 붙인 캐릭터가 그 사람처럼 그려지지 않게 한다.
    input.explicit ? "" : `name: ${input.name}`,
    input.gender || input.details.gender ? `gender: ${input.gender || input.details.gender}` : "",
    input.details.age ? `age: ${input.details.age}` : "",
    input.details.appearance ? `appearance: ${input.details.appearance}` : "",
    input.details.job ? `job: ${input.details.job}` : "",
    input.description ? `about: ${input.description.slice(0, 300)}` : "",
    input.keywords?.length ? `keywords: ${input.keywords.join(", ")}` : "",
    input.scene ? `current scene: ${input.scene.slice(0, 800)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const gender = input.gender || input.details.gender;
  const fallback = input.korean
    ? [`${input.name} 일러스트`, gender && (KOREAN_GENDER[gender] ?? gender), input.details.appearance, input.keywords?.join(", "), "섬세한 일러스트, 부드러운 조명"]
        .filter(Boolean)
        .join(", ")
    : [
        input.explicit ? "adult" : `portrait of ${input.name}`,
        gender,
        input.details.appearance,
        input.moment,
        input.photo,
        input.keywords?.join(", "),
        "detailed illustration, soft lighting",
      ]
        .filter(Boolean)
        .join(", ");
  if (isMockMode()) return fallback;
  const instructions = input.tags
    ? input.explicit
      ? EXPLICIT_TAG_INSTRUCTIONS
      : TAG_PROMPT_INSTRUCTIONS
    : input.explicit
      ? EXPLICIT_PROMPT_INSTRUCTIONS
      : input.korean
        ? KOREAN_PROMPT_INSTRUCTIONS
        : "You write prompts for an image generation model. Output one English prompt (max 70 words) describing a single adult character's appearance, outfit, pose, expression and background as an illustration (not a photograph). Never describe minors or real people. No explanations.";
  try {
    const { model, providerOptions } = utilityModel(input.explicit ? (input.tags ? adultTagModelId() : adultUtilityModelId()) : utilityModelId());
    const { text } = await generateTextWithUsage(
      {
        model,
        instructions,
        prompt: facts,
        temperature: 0.7,
        maxOutputTokens: 400,
        providerOptions,
      },
      { kind: "image_prompt", ...input.usage },
    );
    const cleaned = text.replace(/^["'`]+|["'`]+$/g, "").trim();
    const prompt = (input.tags ? normalizeTags(cleaned) : cleaned).slice(0, 1200);
    // 모델이 빈 답을 주면 캐릭터 정보로 만든 기본 프롬프트를 쓴다.
    return prompt || fallback;
  } catch (err) {
    console.error("[images] prompt suggestion failed", err);
    return fallback;
  }
}

const HANGUL = /[ㄱ-ㆎ가-힣]/;

const TRANSLATE_INSTRUCTIONS = [
  "You translate a Korean prompt into one English prompt for an image generation model.",
  "Keep every visual detail (people count, gender, hair, eyes, body, outfit, pose, expression, background, lighting, art style) and any English words already in it, and add nothing that is not described.",
  "Replace personal names with a short visual description instead of writing them.",
  "Output only the English prompt (max 120 words).",
].join(" ");

/** 번역 시간 제한. 참조 편집 예산(240초)을 더해도 함수 시간(300초) 안에 들게 둔다. */
const TRANSLATE_TIMEOUT_MS = 20_000;

const TRANSLATE_TAG_INSTRUCTIONS = [
  "You convert a Korean prompt into tags for an Illustrious-XL anime illustration model trained on Danbooru tags.",
  TAG_RULES,
].join(" ");

/**
 * 사용자가 쓴 프롬프트에 한글이 있으면 이미지 모델이 알아듣는 영어(태그 프롬프트 모델이면 Danbooru 태그)로 옮긴다. 옮기지 못하면 그대로 쓴다.
 * 실측(2026-10-28, 같은 장면·시드): Z-Image Turbo는 한국어 프롬프트에서 머리·눈 색과 배경을 놓쳤고 WAI는 알아보지 못했다(Qwen Image만 알아들었다).
 * 노골적 수위의 성인 이미지는 일반 보조 모델이 돌려 쓰거나 거절하므로 무검열 모델로 옮긴다.
 * 드립을 차감한 뒤 부르므로 번역이 멈춰도 이미지 생성·환불까지 함수 시간(300초) 안에 끝나게 짧게 끊고 원문으로 그린다(`TRANSLATE_TIMEOUT_MS`).
 */
export async function imageModelPrompt(prompt: string, opts: { tags: boolean; uncensored: boolean; usage?: UsageScope }) {
  if (!HANGUL.test(prompt) || isMockMode()) return prompt;
  try {
    const modelId = opts.uncensored ? (opts.tags ? adultTagModelId() : adultUtilityModelId()) : utilityModelId();
    const { model, providerOptions } = utilityModel(modelId);
    const { text } = await generateTextWithUsage(
      {
        model,
        instructions: opts.tags ? TRANSLATE_TAG_INSTRUCTIONS : TRANSLATE_INSTRUCTIONS,
        prompt,
        temperature: 0.2,
        maxOutputTokens: 400,
        providerOptions,
        abortSignal: AbortSignal.timeout(TRANSLATE_TIMEOUT_MS),
      },
      { kind: "image_prompt", ...opts.usage },
    );
    const cleaned = text.replace(/^["'`]+|["'`]+$/g, "").trim();
    return (opts.tags ? normalizeTags(cleaned) : cleaned).slice(0, 1200) || prompt;
  } catch (err) {
    console.error("[images] prompt translation failed", err);
    return prompt;
  }
}

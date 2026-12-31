import "server-only";
import { inReview } from "@/db";
import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/);
const recipients = z.record(id, z.string().trim().min(1).max(150)).refine((v) => Object.keys(v).length > 0);

// 승인받은 수신업체와 실제 사용 모델을 같은 설정에서 읽는다.
const schema = z
  .strictObject({
    version: id,
    chat: id,
    check: id,
    scene: id,
    vision: id,
    speech: id,
    voice: id,
    krwPerUsd: z.number().positive().max(100000),
    recipients: z.strictObject({ chat_memory: recipients, image: recipients, voice: recipients }),
  })
  .refine(
    (v) =>
      Object.hasOwn(v.recipients.chat_memory, v.chat) &&
      Object.hasOwn(v.recipients.chat_memory, v.check) &&
      Object.hasOwn(v.recipients.image, v.scene) &&
      Object.hasOwn(v.recipients.image, v.vision) &&
      Object.hasOwn(v.recipients.voice, v.speech),
  );

export type AiPolicy = z.infer<typeof schema>;
export type AiTopic = keyof AiPolicy["recipients"];
// 공개 전에는 별도 DB에서 실행 중인 요청에만 모바일 동의와 공급자 제한을 적용한다.
export const mobileConsentScope = () => Boolean(process.env.MOBILE_CONFIG || (process.env.MOBILE_PRELAUNCH_CONFIG && inReview()));
export const liveConsent = () => process.env.NODE_ENV === "production" && mobileConsentScope();

export function aiPolicy(env: Record<string, string | undefined> = process.env) {
  try {
    if (!env.VENICE_API_KEY?.trim()) return null;
    if (env.VENICE_BASE_URL && env.VENICE_BASE_URL.replace(/\/$/, "") !== "https://api.venice.ai/api/v1") return null;
    return schema.parse(JSON.parse(env.MOBILE_AI_POLICY ?? ""));
  } catch {
    return null;
  }
}

/** 앱 대화의 기본 모델. 운영 정책이 없으면 null */
export const chatModelId = () => (liveConsent() ? (aiPolicy()?.chat ?? null) : "gemini-3-8-flash");
/** 앱 대화를 보내도 되는 모델인지. 운영에서는 승인한 수신 목록에 있는 모델만 쓴다 */
export const chatModelAllowed = (id: string) =>
  !liveConsent() || Object.hasOwn(aiPolicy()?.recipients.chat_memory ?? {}, id);

/** 앱 설정에 보여 줄 처리 목적과 받는 업체. 모델 이름은 빼고 업체만 한 번씩 적는다 */
export function aiDisclosure(policy: AiPolicy, topic: AiTopic) {
  const scope = {
    chat_memory: {
      purposes: ["대화·추천 답변 생성", "기억 갱신", "작품 제작·검토", "안전 검사"],
      fields: ["작품과 장면 설정", "호칭과 페르소나", "해당 방의 대화·기억·노트", "선택한 제작 입력"],
    },
    image: {
      purposes: ["이미지 지시문 작성", "이미지 생성·편집", "안전 검사"],
      fields: ["그림 지시와 작품 설정", "선택한 대화와 참조 이미지", "선택한 표지 사진과 생성된 이미지"],
    },
    voice: { purposes: ["음성 합성"], fields: ["선택한 대사와 목소리 설정"] },
  }[topic];
  const companies = Object.values(policy.recipients[topic]).map((name) => name.replace(/\s*\(.*$/, "")).sort((a, b) => a.localeCompare(b, "en"));
  return {
    copyVersion: "ai-v1-" + policy.version,
    recipients: [...new Set(["Venice.ai", ...companies])],
    ...scope,
  };
}

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";

/*
 * 운영 중 관리자 화면에서 바꾸는 설정. 값이 없으면 기본값을 쓴다.
 */

export const SETTING_DEFAULTS = {
  /** 음성 듣기 모델과 기본 보이스 (캐릭터가 따로 정하지 않았을 때) */
  ttsModel: "tts-elevenlabs-turbo-v2-5",
  ttsVoiceFemale: "Sarah",
  ttsVoiceMale: "George",
  /** 대화 중 장면 이미지 생성에 쓰는 이미지 모델 (비어 있으면 기본 이미지 모델) */
  chatImageModel: "",
  /**
   * 장면 이미지 참조 편집 모델: 캐릭터 등록 그림을 넣어 같은 인물로 그린다 (Venice /image/edit).
   * 비우면 참조 없이 장면 이미지 모델로만 그린다. 검열되면 대체 모델로 다시 그린다.
   * 기본은 grok 단독: 실측(2026-10) 장당 6~9초·약 $0.07. gpt-image-2-edit는 장면 충실도는 낫지만 100초 이상·$0.34라 대화에 맞지 않고,
   * 일반 방에서 grok이 검열한 장면은 gpt도 대개 막으므로 대체 모델을 두지 않는다.
   */
  chatImageEditModel: "grok-imagine-quality-edit",
  chatImageEditFallback: "",
  /**
   * 참조 편집으로 그리는 장면 이미지 1장 정가(드립). 장면 이미지 모델 가격은 AI 이미지 화면과 같이 쓰므로 따로 둔다.
   * 기본 230: grok 편집 원가 약 $0.0715(약 101원) 기준 매출총이익률 약 52%, 자동 생성(17% 할인) 190드립은 약 41%.
   */
  chatImageEditCost: 230,
  /**
   * 성인 대화(성인 인증 + 성인 캐릭터) 장면 이미지 모델: 노출·성행위까지 그대로 그리는 무검열 모델. 비우면 끈다.
   * 방에서 본문 장면 이미지(chat_rooms.inline_images, 새 방은 꺼짐)를 켜면 대화 모델이 답변 중 이미지 자리(<image scene/>)를 고르고 그 자리에 자동으로 그린다.
   */
  chatAdultImageModel: "qwen-image-3",
  /** 신규 가입 보너스 지급 여부 */
  signupBonusEnabled: true,
  /** 사용자당 하루 이미지 생성 한도 */
  imageDailyLimit: 50,
  /** AI 원가 화면: 원/USD 환율 */
  usdKrw: 1400,
  /** AI 원가 화면: 차감한 1드립이 실제 매출로 남는 원 (보너스 드립·결제 수수료를 뺀 평균) */
  dripRevenueRatio: 0.8,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
type SettingValue<K extends SettingKey> = (typeof SETTING_DEFAULTS)[K] extends boolean
  ? boolean
  : (typeof SETTING_DEFAULTS)[K] extends number
    ? number
    : string;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key));
  const fallback = SETTING_DEFAULTS[key] as SettingValue<K>;
  if (!row || typeof row.value !== typeof fallback) return fallback;
  return row.value as SettingValue<K>;
}

export async function getAllSettings() {
  const rows = await db.select().from(appSettings);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(
    (Object.keys(SETTING_DEFAULTS) as SettingKey[]).map((k) => {
      const v = map.get(k);
      return [k, typeof v === typeof SETTING_DEFAULTS[k] ? v : SETTING_DEFAULTS[k]];
    }),
  ) as { [K in SettingKey]: SettingValue<K> };
}

export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>) {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

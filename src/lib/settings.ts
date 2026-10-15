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
  /** 신규 가입 보너스 지급 여부 */
  signupBonusEnabled: true,
  /** 사용자당 하루 이미지 생성 한도 */
  imageDailyLimit: 50,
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

/*
 * 캐릭터 음성으로 고를 수 있는 Venice TTS 모델·보이스 (클라이언트에서도 import 가능).
 * 목록은 GET https://api.venice.ai/api/v1/models?type=tts 의 model_spec.voices 중
 * 한국어 문장을 자연스럽게 읽는 다국어 모델만 골랐다(2026-10 확인). 보이스 설명은 자체 작성.
 */

export type VoiceGender = "female" | "male" | "neutral";

export type VoiceOption = {
  /** Venice voice 값 */
  id: string;
  gender: VoiceGender;
  /** 화면에 보여 줄 음색 설명 */
  tone: string;
};

export type VoiceModel = {
  id: string;
  name: string;
  description: string;
  voices: VoiceOption[];
};

export const DEFAULT_TTS_MODEL = "tts-elevenlabs-turbo-v2-5";

export const VOICE_GENDER_LABEL: Record<VoiceGender, string> = {
  female: "여성",
  male: "남성",
  neutral: "중성",
};

export const VOICE_MODELS: VoiceModel[] = [
  {
    id: "tts-elevenlabs-turbo-v2-5",
    name: "ElevenLabs Turbo",
    description: "다국어 기본 모델. 한국어 발음이 안정적이고 응답이 빨라요.",
    voices: [
      { id: "Sarah", gender: "female", tone: "차분하고 단정한" },
      { id: "Jessica", gender: "female", tone: "밝고 생기 있는" },
      { id: "Lily", gender: "female", tone: "부드럽고 다정한" },
      { id: "Charlotte", gender: "female", tone: "우아하고 나긋한" },
      { id: "Matilda", gender: "female", tone: "따뜻하고 친근한" },
      { id: "Alice", gender: "female", tone: "또렷하고 지적인" },
      { id: "Laura", gender: "female", tone: "경쾌하고 발랄한" },
      { id: "Aria", gender: "female", tone: "살짝 허스키한" },
      { id: "Rachel", gender: "female", tone: "침착한 내레이션" },
      { id: "George", gender: "male", tone: "따뜻한 중저음" },
      { id: "Brian", gender: "male", tone: "깊고 묵직한" },
      { id: "Daniel", gender: "male", tone: "단정하고 신뢰감 있는" },
      { id: "Liam", gender: "male", tone: "청량한 청년" },
      { id: "Chris", gender: "male", tone: "편하고 친근한" },
      { id: "Eric", gender: "male", tone: "부드럽고 다감한" },
      { id: "Will", gender: "male", tone: "유쾌하고 장난스러운" },
      { id: "Callum", gender: "male", tone: "거칠고 강렬한" },
      { id: "Charlie", gender: "male", tone: "자연스럽고 캐주얼한" },
      { id: "Roger", gender: "male", tone: "여유롭고 능청스러운" },
      { id: "Bill", gender: "male", tone: "연륜 있는 노년" },
      { id: "River", gender: "neutral", tone: "담백한 중성" },
    ],
  },
  {
    id: "tts-minimax-speech-02-hd",
    name: "MiniMax Speech HD",
    description: "감정 표현이 풍부한 고음질 모델. 30개 이상 언어를 지원해요.",
    voices: [
      { id: "SweetGirl", gender: "female", tone: "달콤하고 사랑스러운" },
      { id: "LovelyGirl", gender: "female", tone: "귀엽고 상냥한" },
      { id: "LivelyGirl", gender: "female", tone: "활발하고 통통 튀는" },
      { id: "ExuberantGirl", gender: "female", tone: "에너지 넘치는" },
      { id: "InspirationalGirl", gender: "female", tone: "힘을 주는 맑은" },
      { id: "CalmWoman", gender: "female", tone: "고요하고 차분한" },
      { id: "WiseWoman", gender: "female", tone: "지혜롭고 성숙한" },
      { id: "YoungKnight", gender: "male", tone: "씩씩한 소년 기사" },
      { id: "CasualGuy", gender: "male", tone: "털털하고 편안한" },
      { id: "ElegantMan", gender: "male", tone: "기품 있는 신사" },
      { id: "PatientMan", gender: "male", tone: "다정하고 참을성 있는" },
      { id: "DeterminedMan", gender: "male", tone: "단호하고 결연한" },
      { id: "DeepVoiceMan", gender: "male", tone: "낮고 울림 있는" },
      { id: "ImposingManner", gender: "male", tone: "위엄 있고 압도적인" },
      { id: "FriendlyPerson", gender: "neutral", tone: "친절한 안내" },
    ],
  },
  {
    id: "tts-gemini-3-1-flash",
    name: "Gemini Flash TTS",
    description: "말의 리듬과 억양이 자연스러운 다국어 모델이에요.",
    voices: [
      { id: "Kore", gender: "female", tone: "단단하고 또렷한" },
      { id: "Leda", gender: "female", tone: "앳되고 산뜻한" },
      { id: "Zephyr", gender: "female", tone: "밝고 경쾌한" },
      { id: "Aoede", gender: "female", tone: "산들바람처럼 가벼운" },
      { id: "Achernar", gender: "female", tone: "속삭이듯 부드러운" },
      { id: "Sulafat", gender: "female", tone: "따뜻하고 포근한" },
      { id: "Vindemiatrix", gender: "female", tone: "온화하고 섬세한" },
      { id: "Puck", gender: "male", tone: "명랑하고 들뜬" },
      { id: "Charon", gender: "male", tone: "차분한 설명조" },
      { id: "Fenrir", gender: "male", tone: "흥분 잘하는 열혈" },
      { id: "Orus", gender: "male", tone: "단호한 저음" },
      { id: "Algenib", gender: "male", tone: "거칠고 걸걸한" },
      { id: "Achird", gender: "male", tone: "친근한 동네 형" },
      { id: "Iapetus", gender: "male", tone: "맑고 깔끔한" },
    ],
  },
  {
    id: "tts-qwen3-1-7b",
    name: "Qwen3 TTS",
    description: "한국어 전용 보이스가 있는 모델이에요.",
    voices: [{ id: "Sohee", gender: "female", tone: "한국어 원어민 여성" }],
  },
];

/** 미리 듣기에 쓰는 고정 문장 */
export const VOICE_PREVIEW_TEXT = "안녕하세요. 오늘 하루는 어땠어요? 천천히, 하나도 빠짐없이 다 들려줘요.";
/** 미리 듣기 하루 한도 (사용자당) */
export const VOICE_PREVIEW_DAILY_LIMIT = 10;

export function findVoiceModel(id: string | null | undefined) {
  return VOICE_MODELS.find((m) => m.id === id) ?? null;
}

export function isValidVoice(model: string, voice: string) {
  return Boolean(findVoiceModel(model)?.voices.some((v) => v.id === voice));
}

export function voiceDisplayName(model: string, voice: string) {
  const m = findVoiceModel(model);
  const v = m?.voices.find((o) => o.id === voice);
  if (!m || !v) return voice;
  return `${v.id} · ${VOICE_GENDER_LABEL[v.gender]} · ${v.tone}`;
}

export const VOICE_CHOICES = ["default", "a", "b"] as const;
export type VoiceChoice = (typeof VOICE_CHOICES)[number];
export type VoiceQuote = {
  id: VoiceChoice;
  label: string;
  sample?: string;
  hash: string;
  cost: number;
};

/** 서비스 운영 값. 운영 중 바꿀 일이 잦아지면 DB 설정 테이블로 옮긴다. */
export const APP_NAME = "Drip Chat";
/** 홈 추천 성향 쿠키 (all | female | male) */
export const GENDER_COOKIE = "drip_gender";
export const POINT_NAME = "드립";

export const SIGNUP_BONUS = 300;
export const CHECKIN_REWARD = 30;
/** 무료(cost 0) 모델의 하루 응답 한도. 운영 비용 보호용 */
export const FREE_DAILY_LIMIT = 100;
export const CHAT_MESSAGE_MAX = 4000;

export const CHARACTER_NAME_MAX = 20;
export const CHARACTER_DESCRIPTION_MAX = 500;
export const CHARACTER_PROMPT_MAX = 8000;
export const CHARACTER_TAGS_MAX = 10;
export const CHARACTER_IMAGES_MAX = 30;
export const SCENARIOS_MAX = 5;
export const KEYWORD_BOOKS_MAX = 50;
/** 제작 화면 채팅 테스트 횟수 */
export const PREVIEW_CHAT_LIMIT = 10;
/** 로어북: 최근 몇 개 메시지에서 키워드를 찾을지, 최대 몇 개를 주입할지 */
export const LOREBOOK_SCAN_MESSAGES = 5;
export const LOREBOOK_MAX_ENTRIES = 3;

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
export const UPLOAD_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

/**
 * 모의 충전(실결제 없이 드립 적립) 허용 여부. 개발에서는 기본 허용, 운영에서는
 * ENABLE_MOCK_PAYMENTS=true 로 명시해야만 열린다. 실결제 연동 시 끈다.
 */
export const MOCK_PAYMENTS_ENABLED =
  process.env.ENABLE_MOCK_PAYMENTS === "true" ||
  (process.env.ENABLE_MOCK_PAYMENTS !== "false" && process.env.NODE_ENV !== "production");

export const NICKNAME_MAX = 20;

/** 모의 충전 상품 (실결제 연동 전) */
export const CHARGE_PRODUCTS = [
  { id: "drip-100", amount: 100, bonus: 0, price: 1100 },
  { id: "drip-500", amount: 500, bonus: 25, price: 5500 },
  { id: "drip-1000", amount: 1000, bonus: 80, price: 11000 },
  { id: "drip-3000", amount: 3000, bonus: 300, price: 33000 },
] as const;

export const OUTPUT_LEVELS = [
  { value: 1, label: "짧게", hint: "1~2문단", maxTokens: 600 },
  { value: 2, label: "보통", hint: "3~4문단", maxTokens: 1200 },
  { value: 3, label: "길게", hint: "5문단 이상", maxTokens: 2400 },
] as const;

export const THINKING_LEVELS = [
  { value: "none", label: "끄기" },
  { value: "low", label: "낮음" },
  { value: "medium", label: "보통" },
  { value: "high", label: "높음" },
] as const;

export const MEMORY_LIMITS = [
  { value: 20, label: "짧게 (최근 20개)" },
  { value: 40, label: "보통 (최근 40개)" },
  { value: 80, label: "길게 (최근 80개)" },
] as const;

export type OutputLevel = (typeof OUTPUT_LEVELS)[number]["value"];
export type ThinkingLevel = (typeof THINKING_LEVELS)[number]["value"];

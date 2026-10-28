/** 서비스 운영 값. 운영 중 바꿀 일이 잦아지면 DB 설정 테이블로 옮긴다. */
export const APP_NAME = "Drip Chat";
/** 재화 이름. 1드립 ≈ 1원 기준으로 값을 정한다 */
export const POINT_NAME = "드립";
/** 크리에이터 수익 단위 */
export const STAR_NAME = "스타";

/** 가입 축하 드립 (출시 조건 2026-10: 1,000드립) */
export const SIGNUP_BONUS = 1000;
/** 가입 보너스 드립 유효기간(일) */
export const SIGNUP_BONUS_DAYS = 30;
/** 출석 기본 보상 (출시 조건 2026-10: 하루 100드립, 7일 뒤 소멸) */
export const CHECKIN_REWARD = 100;
/** 출석·룰렛 등 이벤트성 보너스 드립 유효기간(일) */
export const EVENT_BONUS_DAYS = 7;
/** 출석 플러스 패스 보유 시 출석마다 추가 지급 */
export const CHECKIN_PLUS_BONUS = 1500;
/* 연속 출석 보너스·룰렛 칸은 관리자 운영 설정(리워드)에서 켜고 금액을 정한다(settings.ts, 기본은 꺼짐). */

/** 추천인 코드 보상: 추천한 사람·가입한 사람 각각 */
export const REFERRAL_REWARD = 2000;
/** 추천한 사람이 30일 동안 보상을 받을 수 있는 최대 초대 수 */
export const REFERRAL_MONTHLY_CAP = 10;
export const REFERRAL_BONUS_DAYS = 30;

/** 후원: 고를 수 있는 금액과 크리에이터에게 적립되는 스타 비율 */
export const DONATION_AMOUNTS = [1000, 3000, 5000, 10000, 50000] as const;
export const DONATION_MIN = 1000;
export const DONATION_MAX = 1_000_000;
/** 후원액 중 크리에이터에게 적립되는 비율 (수수료 30%) */
export const DONATION_STAR_RATE = 0.7;
export const DONATION_MESSAGE_MAX = 100;

/** 스타샵: 스타를 드립(만료 없는 보너스)으로 교환 */
export const STAR_EXCHANGE_PRODUCTS = [
  { id: "star-1000", stars: 1000, drip: 1000 },
  { id: "star-5000", stars: 5000, drip: 5250 },
  { id: "star-10000", stars: 10000, drip: 11000 },
  { id: "star-50000", stars: 50000, drip: 57500 },
] as const;
/** 정산(현금화) 신청 최소 스타. 1스타 = 1원 기준 */
export const PAYOUT_MIN_STARS = 30_000;
export const STAR_WON = 1;
/** 단독 공개 설정 후 해제할 수 없는 기간(일) */
export const EXCLUSIVE_LOCK_DAYS = 100;

/** 유저노트 길이. 확장하면 메시지마다 USER_NOTE_EXTEND_COST 추가 차감 */
export const USER_NOTE_MAX = 2000;
export const USER_NOTE_EXTENDED_MAX = 4000;
export const USER_NOTE_EXTEND_COST = 5;
export const USER_NOTES_MAX = 20;
export const USER_NOTE_TITLE_MAX = 30;

/** 메모리북 최대 길이와 자동 요약 주기(이 개수만큼 새 메시지가 쌓이면 갱신) */
export const MEMORY_BOOK_MAX = 3000;
export const MEMORY_BOOK_INTERVAL = 20;
/** 세부기억: 기억 조각 하나가 요약하는 메시지 수, 불러오는 조각 수 범위 */
export const MEMORY_CHUNK_MESSAGES = 12;
export const MEMORY_CHUNKS_BASE = 5;
export const MEMORY_CHUNKS_MAX = 20;
/** 기본 조각 수를 넘겨 5개씩 늘릴 때마다 메시지당 추가 차감 */
export const MEMORY_CHUNKS_STEP_COST = 10;
export const MEMORY_CHUNK_MAX_CHARS = 600;

/** 음성 듣기: 대사 100자당 차감 드립 (같은 답변을 다시 들으면 무료) */
export const TTS_COST_PER_100 = 10;

/** 로어북: 무료로 적용되는 개수, 그보다 많이 적용할 때 개당 추가 차감, 최대 적용 개수 */
export const LOREBOOK_FREE_ENTRIES = 5;
export const LOREBOOK_EXTRA_COST = 3;
export const LOREBOOK_MAX_LIMIT = 15;

/** 대화 분기: 하루 최대 횟수 */
export const BRANCH_DAILY_LIMIT = 10;

/**
 * 장면 이미지(대화 중 생성) 자동 생성 할인율. 화면에는 반올림해 17%로 보인다.
 * 0.174: 참조 편집 정가 230드립이 자동 190드립이 되게 맞춘 값(2026-10 가격 인상, 장당 매출총이익률 약 41%).
 */
export const AUTO_IMAGE_DISCOUNT = 0.174;

/** 탈퇴 후 같은 이메일로 재가입할 수 없는 기간(일) */
export const REJOIN_BLOCK_DAYS = 7;
/** 무료(cost 0) 모델의 하루 응답 한도. 운영 비용 보호용 (출시 조건 2026-10: 하루 30회) */
export const FREE_DAILY_LIMIT = 30;
/** 무료(cost 0) 모델이 함께 읽는 최근 대화 수 상한. 기억 범위를 더 길게 골라도 이만큼만 보낸다 (출시 조건 2026-10) */
export const FREE_MEMORY_LIMIT = 20;
export const CHAT_MESSAGE_MAX = 4000;
/** 채팅 화면에 보여 줄 메시지 수 상한 (긴 방에서 화면·직렬화 비용을 묶는다) */
export const ROOM_MESSAGES_LIMIT = 400;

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
export const LOREBOOK_MAX_ENTRIES = 5;

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
/** 사용자당 하루 업로드 총량 (저장소 고갈 방지) */
export const UPLOAD_DAILY_BYTES = 50 * 1024 * 1024;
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
  { id: "drip-1000", amount: 1000, bonus: 0, price: 1000 },
  { id: "drip-5000", amount: 5000, bonus: 250, price: 5000 },
  { id: "drip-10000", amount: 10000, bonus: 800, price: 10000 },
  { id: "drip-30000", amount: 30000, bonus: 3000, price: 30000 },
  { id: "drip-50000", amount: 50000, bonus: 7500, price: 50000 },
] as const;

/**
 * 답변 길이 추가 차감(답변이 끝난 뒤 실제 본문 글자 수로 받는다, lib/chat/pricing.ts의 lengthCharge, 2026-10-27 결정).
 * 기본 차감에 본문 LENGTH_INCLUDED_CHARS자가 들어 있고, 추가 차감이 있는 단계에서만 그보다 긴 본문을 다 채운 LENGTH_UNIT_CHARS자마다
 * 모델 가격 × LENGTH_UNIT_RATE(반올림, 최소 1드립)씩 받는다. 무료 모델에는 붙지 않는다.
 * 글자 수는 화면에 보이는 본문이라 이용자가 직접 셀 수 있고, 숨은 추론 토큰은 세지 않는다(기본 가격에 들어 있다).
 */
export const LENGTH_INCLUDED_CHARS = 1500;
export const LENGTH_UNIT_CHARS = 100;
export const LENGTH_UNIT_RATE = 0.05;
/** 출력 상한·제한 시간에 잘린 답변은 추가 차감을 받지 않고, 본문이 이보다 짧으면 기본 차감까지 돌려준다(커뮤니티 하한 1,000자) */
export const TRUNCATED_REFUND_CHARS = 1000;

/**
 * 답변 길이. chars는 본문(상태 태그 제외, 공백 포함) 목표 글자 수로, 프롬프트에 그대로 지시하고 모델별 출력 상한도 이 값으로 정한다
 * (lib/ai/reply-budget.ts). billedChars는 추가 차감을 셀 본문 글자 수의 상한(목표의 1.2배)으로, 보내기 전에 보여 주는 '최대'를 넘지 않게 한다.
 * 0이면 추가 차감이 없다('짧게'·'보통'은 모델이 넘쳐 써도 기본만 받는다). 유저노트·메시지로 길게 쓰라고 해도 매 턴 리마인더의
 * 범위를 따라 '보통'이 늘지 않았다(2026-10-27 실측, docs/ARCHITECTURE.md의 답변 길이 추가 차감).
 */
export const OUTPUT_LEVELS = [
  { value: 1, label: "짧게", chars: 800, hint: "약 800자", billedChars: 0 },
  { value: 2, label: "보통", chars: 1500, hint: "약 1,500자", billedChars: 0 },
  { value: 3, label: "길게", chars: 3000, hint: "약 3,000자", billedChars: 3600 },
  { value: 4, label: "아주 길게", chars: 5000, hint: "약 5,000자", billedChars: 6000 },
] as const;
/**
 * 기본 답변 길이 '보통'(약 1,500자). 커뮤니티(AI 채팅 여성향 갤러리)는 1,000자 미만을 짧다고 보고 1,500~2,500자에 만족한다(2026-10-27 결정).
 * 이미 고른 기기는 그 값을 그대로 쓴다.
 */
export const DEFAULT_OUTPUT_LEVEL: OutputLevel = 2;

/** 캐릭터 응답 언어 */
export const OUTPUT_LANGUAGES = [
  { value: "ko", label: "한국어", prompt: "한국어" },
  { value: "en", label: "English", prompt: "English" },
  { value: "ja", label: "日本語", prompt: "日本語" },
  { value: "zh", label: "中文", prompt: "简体中文" },
] as const;
export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number]["value"];

/** 말풍선 색 (채팅방 스타일) */
export const BUBBLE_COLORS = [
  { value: "violet", label: "바이올렛", className: "bg-primary/15 ring-primary/25" },
  { value: "pink", label: "핑크", className: "bg-pink-500/15 ring-pink-500/30" },
  { value: "blue", label: "블루", className: "bg-sky-500/15 ring-sky-500/30" },
  { value: "green", label: "그린", className: "bg-emerald-500/15 ring-emerald-500/30" },
  { value: "amber", label: "앰버", className: "bg-amber-500/15 ring-amber-500/30" },
  { value: "gray", label: "그레이", className: "bg-muted ring-border" },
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

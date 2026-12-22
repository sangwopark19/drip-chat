/** 서비스 운영 값. 운영 중 바꿀 일이 잦아지면 DB 설정 테이블로 옮긴다. */
export const APP_NAME = "아른";
/** 재화 이름. 1크라운 = 결제 1원 기준으로 값을 정한다 (2026-11 정책안 v2.8에서 '드립' → '크라운', 코드·DB의 point·drip 이름은 그대로) */
export const POINT_NAME = "크라운";
/** 제작자 수익 단위 (현금 정산 1플로린 = 1원(STAR_WON)·크라운 교환 1:1, 2026-11 '스타' → '플로린', 코드·DB의 star 이름은 그대로) */
export const STAR_NAME = "플로린";
/** 파운딩 제작자(클로즈베타 제작자 + 출시 뒤 선착순)의 화면 이름 (2026-11-05 '파운딩' → '베타 크리에이터', 2026-11-18 '크리에이터'·'작가' 호칭을 '제작자'로 통일. 코드·DB의 founding·creator 이름은 그대로) */
export const FOUNDING_NAME = "베타 제작자";

/**
 * 유료(충전) 크라운 유효기간(년). 충전한 날부터 센다.
 * 1년으로 둔 이유: 결제대행사·카드사는 충전형 재화를 환금성·선불 상품으로 보고 오래 쌓아 두는 구조를 꺼린다
 * (토스페이먼츠 심사 안내: 비실물 상품은 제공기간 표기, 카카오페이: 비실물 12개월 초과 서비스 제한, 웹 결제를 쓰는 경쟁 서비스도 1년).
 * 이용약관·결제 화면 안내와 유료 묶음(point_lots)의 만료일 계산(lib/paid-expiry.ts)이 이 값을 쓴다(docs/ARCHITECTURE.md 재화).
 */
export const PAID_POINT_VALID_YEARS = 1;
/**
 * 유효기간이 지난 유료 크라운도 연장·환불을 청구할 수 있는 기간(년, 충전한 날부터). 상사 소멸시효(상법 제64조)와 같은 5년.
 * 유효기간을 5년보다 짧게 두는 대신 이 기간에는 환불받을 길을 열어 둔다(신유형 상품권 표준약관과 같은 구조).
 */
export const PAID_POINT_CLAIM_YEARS = 5;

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
/* 누적 출석 보너스·출석한 날의 무료 답변·룰렛 칸은 관리자 운영 설정(리워드)에서 켜고 값을 정한다(settings.ts, 기본은 꺼짐). */

/** 친구 초대 보상: 친구가 첫 실결제를 하면 추천한 사람·가입한 사람 각각 (2026-11 정책안 v2.8: 양쪽 합 2,000, lib/referrals.ts) */
export const REFERRAL_REWARD = 1000;
/**
 * 팬 유입 보상(정책안 v2.8 3.4): 내 초대 코드(제작자 링크)로 가입한 친구가 결제하면, 추천인이 제작자(등급 있음)일 때
 * 첫 실결제부터 FAN_REWARD_MONTHS개월 동안 결제액의 FAN_REWARD_RATE를 스타로 준다(lib/referrals.ts).
 */
export const FAN_REWARD_RATE = 0.05;
export const FAN_REWARD_MONTHS = 6;
/** 추천한 사람이 30일 동안 보상을 받을 수 있는 최대 초대 수 */
export const REFERRAL_MONTHLY_CAP = 10;
export const REFERRAL_BONUS_DAYS = 30;

/** 후원: 고를 수 있는 금액과 제작자에게 적립되는 스타 비율 */
export const DONATION_AMOUNTS = [1000, 3000, 5000, 10000, 50000] as const;
export const DONATION_MIN = 1000;
export const DONATION_MAX = 1_000_000;
/**
 * 후원액 중 제작자에게 적립되는 비율. 2026-11 정책안 v2.8: 기본 80%, 베스트 등급 이상 85%
 * (87%를 넘으면 부가세·결제 수수료로 손해). 등급별 적용은 lib/creator.ts donationRate.
 */
export const DONATION_STAR_RATE = 0.8;
export const DONATION_STAR_RATE_HIGH = 0.85;
/** 후원 85%를 받는 제작자 등급 ID (베스트·파트너·오리지널, lib/creator.ts CREATOR_GRADES) */
export const DONATION_HIGH_GRADES: readonly string[] = ["star", "legend", "official"];
export const DONATION_MESSAGE_MAX = 100;

/**
 * 플로린샵: 플로린을 보너스 크라운으로 1:1 교환한다(교환 보너스 없음, 유효기간 STAR_EXCHANGE_POINT_DAYS일).
 * - 2026-11-05 교환 보너스(5~15%)를 없애고 유효기간을 둔 근거는 '크라운 지급 비용(AI 원가~구매 대체분)이 현금 0.8원보다 커질 수 있다'였다.
 *   2026-11-06 현금 정산을 1원으로 올린 뒤에는 구매 대체분이어도 1크라운 순수익 약 0.87원(부가세·결제 수수료 뺀 값)이라 현금보다 작아 이 근거는 없다.
 * - 그래도 그대로 두는 근거(2026-11-06): 1플로린 = 현금 1원 = 1크라운(결제 1원)으로 액면이 같아 보너스를 얹을 까닭이 없고, 보너스 15%면
 *   크라운 비용이 현금과 같아진다(0.87원 × 1.15 ≈ 1원). 유효기간은 다른 보너스 크라운처럼 쓰지 않은 잔액이 무기한 쌓이지 않게 하고,
 *   AI 원가가 오르면(2027-01 Gemini Flash 단가 2배) 쌓인 크라운의 비용도 오르기 때문이다. 운영 정책·모집 글에 '교환 크라운 1년'으로 공개했다.
 */
export const STAR_EXCHANGE_PRODUCTS = [
  { id: "star-1000", stars: 1000, drip: 1000 },
  { id: "star-5000", stars: 5000, drip: 5000 },
  { id: "star-10000", stars: 10000, drip: 10000 },
  { id: "star-50000", stars: 50000, drip: 50000 },
] as const;
/** 플로린샵에서 교환한 보너스 크라운의 유효기간(일) */
export const STAR_EXCHANGE_POINT_DAYS = 365;
/** 정산(현금화) 신청 최소 플로린 (2026-11 정책안 v2.8: 3만 → 1만. 2026-11-06 베타 제작자 면제를 없애 모두 같은 기준) */
export const PAYOUT_MIN_STARS = 10_000;
/** 정산 지급일: 매월 10일·25일(월 2회). 그 전날까지 신청한 몫을 지급한다 */
export const PAYOUT_DAYS = [10, 25] as const;
/** 현금 정산 환산: 1플로린 = 1원 (2026-11-05 0.8원 → 2026-11-06 1원, 크라운 교환은 1:1). 원 금액은 lib/payouts.ts starsToWon으로 계산한다 */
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
/** 탈퇴 신청 뒤 계정을 지우기 전까지 기다리는 기간(일). 이 동안 다시 로그인해 철회하거나 캐릭터를 내려받을 수 있다 (lib/withdrawal.ts) */
export const WITHDRAWAL_GRACE_DAYS = 30;
/** 탈퇴한 제작자의 캐릭터를 다른 이용자의 대화방에 남길 때 넘겨받는 시스템 계정 id (로그인 수단이 없다) */
export const WITHDRAWN_CREATOR_ID = "withdrawn-creator";
/** 무료(cost 0) 모델의 하루 응답 한도. 운영 비용 보호용 (출시 조건 2026-10: 하루 30회) */
export const FREE_DAILY_LIMIT = 30;
/** 무료(cost 0) 모델이 함께 읽는 최근 대화 수 상한. 기억 범위를 더 길게 골라도 이만큼만 보낸다 (출시 조건 2026-10) */
export const FREE_MEMORY_LIMIT = 20;
export const CHAT_MESSAGE_MAX = 4000;
/** 채팅 화면에 보여 줄 메시지 수 상한 (긴 방에서 화면·직렬화 비용을 묶는다) */
export const ROOM_MESSAGES_LIMIT = 400;

/*
 * 캐릭터 제작 한도는 투킷 제작 화면과 같게 맞췄다(2026-10-30, docs/tookit-character-editor.md).
 * 프롬프트 및 로어북 저장 한도는 모든 작품에 공통이다.
 */
export const CHARACTER_NAME_MAX = 20;
export const CHARACTER_DESCRIPTION_MAX = 3000;
export const CHARACTER_AI_SUMMARY_MAX = 500;
/** 한 줄 소개: 휴대폰 목록 카드(표지 아래 두 줄)에 다 보이는 길이 */
export const CHARACTER_TAGLINE_MAX = 40;
/** 모든 시스템 템플릿에 공통으로 적용하는 제작자 프롬프트 한도 */
export const CHARACTER_PROMPT_MAX = 10_000;
/** 해시태그: 최소 1개, 최대 10개 */
export const CHARACTER_TAGS_MAX = 10;
/** 대표 이미지를 포함한 캐릭터 이미지(에셋) 수 */
export const CHARACTER_IMAGES_MAX = 100;
/** 시작 설정: 기본 1개 + 추가 2개 */
export const SCENARIOS_MAX = 3;
export const KEYWORD_BOOKS_MAX = 100;
/** 제작 화면 채팅 테스트 횟수 */
export const PREVIEW_CHAT_LIMIT = 10;
/** 로어북: 최근 몇 개 메시지에서 키워드를 찾을지, 최대 몇 개를 주입할지 */
export const LOREBOOK_SCAN_MESSAGES = 5;
export const LOREBOOK_MAX_ENTRIES = 5;

/*
 * 인물 카드 (다인캐·시뮬레이션의 등장인물, 2026-12). 메인 프롬프트(CHARACTER_PROMPT_MAX)와 따로 저장하고 따로 센다.
 * 로어북과 합치지 않는다: 적용 개수(lorebookApplied)에 세지 않고 추가 차감도 없다.
 */
/**
 * 한 작품의 인물 카드 수. 10장이던 것을 2026-12 다인캐 제작자 요청(17명 작품 이식)으로 20장으로 늘렸다.
 * 카드 수가 늘어도 한 턴에 불러오는 본문은 CAST_TURN_MAX_*로 묶이고, 늘 들어가는 명단(이름·별명·한 줄 역할)은 시스템 프롬프트 캐시 안에 있다.
 */
export const CAST_MAX = 20;
/** 카드 한 장의 긴 설정(인물 설정·말투·관계와 호칭) 합계 글자 수 */
export const CAST_CARD_MAX_CHARS = 3_000;
/** 별명: 최대 개수와 한 개의 길이 */
export const CAST_ALIASES_MAX = 3;
export const CAST_ALIAS_MAX = 15;
/** 카드를 불러올 키워드: 최대 개수와 한 개의 길이 */
export const CAST_KEYWORDS_MAX = 5;
export const CAST_KEYWORD_MAX = 15;
/** 한 줄 역할 (명단에 늘 들어간다) */
export const CAST_ROLE_MAX = 60;
/**
 * 한 턴에 불러오는 인물 카드 예산. 명단(이름·별명·한 줄 역할)은 예산과 관계없이 늘 보내고, 카드 본문만 이 안에서 고른다.
 * 실측 전 초기값이다: 3·5·10·20명 작품으로 답변 품질·원가를 재고 조정한다 (예산이 커지면 매 턴 캐시 밖 입력이 그만큼 는다).
 */
export const CAST_TURN_MAX_CARDS = 4;
export const CAST_TURN_MAX_CHARS = 6_000;
/**
 * 불러온 카드를 두는 곳.
 * - context: 마지막 사용자 턴 뒤의 턴 문맥(캐시 경계 뒤). 장면이 바뀌어도 시스템 프롬프트·대화 기록 캐시가 그대로다.
 * - system: 시스템 프롬프트 맨 끝. 모델이 더 강하게 따르지만 장면 인물이 바뀌는 턴마다 대화 기록 캐시를 새로 쓴다.
 */
export type CastCardPlacement = "context" | "system";
export const CAST_CARD_PLACEMENT: CastCardPlacement = "context";
/**
 * 불러올 인물을 고르는 순서 (앞이 먼저, lib/ai/cast.ts selectCast).
 * pinned 항상 불러오기 → opening 시작 장면 인물(첫 CAST_OPENING_TURNS턴) → user 방금 사용자 메시지에 나온 이름·별명
 * → scene 직전 답변이 밝힌 장면 인물 → recent 최근 LOREBOOK_SCAN_MESSAGES개 메시지에 나온 이름·별명 → keyword 키워드
 * user가 scene보다 앞이다: 장면에 인물이 많아 예산(CAST_TURN_MAX_CARDS·CAST_TURN_MAX_CHARS)이 차도, 사용자가 이번 턴에 직접 부른
 * 장면 밖 인물의 카드는 들어간다. 밀려난 장면 인물은 명단 한 줄과 최근 대화가 남는다.
 */
export const CAST_PRIORITY = ["pinned", "opening", "user", "scene", "recent", "keyword"] as const;
/** 시작 설정의 '시작 장면 등장인물'을 불러오는 사용자 턴 수 (그 뒤로는 답변이 밝힌 장면 인물을 따른다) */
export const CAST_OPENING_TURNS = 2;
/** 답변의 상태 태그에 cast가 빠졌을 때 거슬러 올라가 볼 답변 수 */
export const CAST_SCENE_LOOKBACK = 3;
/** 제작 화면 'AI로 후보 찾기': 사용자당 하루 횟수 (차감 없음) */
export const CAST_CANDIDATES_DAILY_LIMIT = 10;

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
/** 사용자당 하루 업로드 총량 (저장소 고갈 방지). 제작자 계정은 UPLOAD_DAILY_BYTES_CREATOR (lib/upload-limits.ts) */
export const UPLOAD_DAILY_BYTES = 50 * 1024 * 1024;
/** 제작자 계정의 하루 업로드 총량 (에셋을 한꺼번에 올리는 제작 화면) */
export const UPLOAD_DAILY_BYTES_CREATOR = 200 * 1024 * 1024;
/** 피드백 첨부의 하루 총량. 업로드 한도와 따로 센다 */
export const FEEDBACK_DAILY_BYTES = 20 * 1024 * 1024;
export const UPLOAD_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

/**
 * 모의 충전(실결제 없이 드립 적립) 허용 여부. 개발에서는 기본 허용, 운영에서는
 * ENABLE_MOCK_PAYMENTS=true 로 명시해야만 열린다. 실결제 연동 시 끈다.
 */
export const MOCK_PAYMENTS_ENABLED =
  process.env.ENABLE_MOCK_PAYMENTS === "true" ||
  (process.env.ENABLE_MOCK_PAYMENTS !== "false" && process.env.NODE_ENV !== "production");

export const NICKNAME_MAX = 20;

/**
 * 충전 상품. 보너스는 2026-11 정책안 v2.8의 결제 연동 혜택 중 '충전 보너스·스텝업 1.5%'(결제액 대비 AI 원가) 안에 들게
 * 5·6·8·10%로 줄였다(이전 5·8·10·15%는 상품 비중 가정으로 원가 약 1.7%). 결제 1건 보너스 합산은 BONUS_TOTAL_CAP 이하다.
 */
export const CHARGE_PRODUCTS = [
  { id: "drip-1000", amount: 1000, bonus: 0, price: 1000 },
  { id: "drip-5000", amount: 5000, bonus: 250, price: 5000 },
  { id: "drip-10000", amount: 10000, bonus: 600, price: 10000 },
  { id: "drip-30000", amount: 30000, bonus: 2400, price: 30000 },
  { id: "drip-50000", amount: 50000, bonus: 5000, price: 50000 },
] as const;
/** 첫 충전 혜택(관리자 설정으로 켠다): 이 상품을 처음 충전하면 충전한 만큼 보너스를 더 준다(lib/coupon-gifts.ts) */
export const FIRST_CHARGE_GIFT_PRODUCTS: readonly string[] = ["drip-1000", "drip-5000"];
export const FIRST_CHARGE_GIFT_DAYS = 30;
/** 결제 1건에 붙는 보너스 액면 합산 상한(상품 보너스 + 충전 스텝업 + 페이백 위크, 결제 금액 대비). 정책안 v2.8 원칙 */
export const BONUS_TOTAL_CAP = 0.25;

/**
 * @deprecated 2026-10-27~10-29의 글자 기준 답변 길이 추가 차감. 채팅은 2026-10-30부터 토큰 기준(아래 출력량·생각)으로 받는다.
 * 상점 비용 안내(components/store/cost-guide.tsx)가 아직 이 값과 OUTPUT_LEVELS로 안내문을 만들어, 그쪽을 옮기면 함께 지운다.
 */
export const LENGTH_INCLUDED_CHARS = 1500;
/** @deprecated LENGTH_INCLUDED_CHARS 참고 */
export const LENGTH_UNIT_CHARS = 100;
/** @deprecated LENGTH_INCLUDED_CHARS 참고 */
export const LENGTH_UNIT_RATE = 0.05;
/** 출력 상한·제한 시간에 잘린 답변은 추가 차감을 받지 않고, 본문이 이보다 짧으면 기본 차감까지 돌려준다(커뮤니티 하한 1,000자) */
export const TRUNCATED_REFUND_CHARS = 1000;

/** @deprecated 2026-10-29까지의 답변 길이 4단계. LENGTH_INCLUDED_CHARS 참고 (이전 캐릭터 설정 값은 lib/model-output.ts의 legacyMultiplier로 옮긴다) */
export const OUTPUT_LEVELS = [
  { value: 1, label: "짧게", chars: 800, hint: "약 800자", billedChars: 0 },
  { value: 2, label: "보통", chars: 1500, hint: "약 1,500자", billedChars: 0 },
  { value: 3, label: "길게", chars: 3000, hint: "약 3,000자", billedChars: 3600 },
  { value: 4, label: "아주 길게", chars: 5000, hint: "약 5,000자", billedChars: 6000 },
] as const;

/*
 * 출력량·생각 (투킷식, 2026-10-30 사용자 결정). 답변 길이 단계(OUTPUT_LEVELS)를 대신한다.
 * - 출력량 배수: 모델 기본 출력 토큰(lib/model-output.ts의 outputBaseTokens) × 배수가 답변 출력 상한이다.
 *   기본 출력 토큰은 기본 차감에 들어 있고, 넘친 출력 토큰을 OUTPUT_TOKEN_UNIT개마다 모델 가격 × OUTPUT_TOKEN_RATE씩 받는다.
 * - 생각: 빠름·보통·깊음. 생각을 지원하는 모델에서 THINKING_BASE_TOKENS를 넘은 추론 토큰을 100개마다 모델 가격 × THINKING_TOKEN_RATE씩 받는다.
 * 비율은 투킷 모델표(초과 100토큰당 정가의 약 6%, 생각 약 3%)를 따랐다(docs/tookit-character-editor.md 9장).
 */
export const OUTPUT_MULTIPLIERS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
export type OutputMultiplier = (typeof OUTPUT_MULTIPLIERS)[number];
export const DEFAULT_OUTPUT_MULTIPLIER: OutputMultiplier = 1;
export const OUTPUT_TOKEN_UNIT = 100;
export const OUTPUT_TOKEN_RATE = 0.06;
export const THINKING_BASE_TOKENS = 200;
export const THINKING_TOKEN_RATE = 0.03;
export const THINKING_EFFORTS = [
  { value: "low", label: "빠름" },
  { value: "mid", label: "보통" },
  { value: "high", label: "깊음" },
] as const;
export type ThinkingEffort = (typeof THINKING_EFFORTS)[number]["value"];
export const DEFAULT_THINKING_EFFORT: ThinkingEffort = "low";

/** 캐릭터 응답 언어 */
export const OUTPUT_LANGUAGES = [
  { value: "ko", label: "한국어", prompt: "한국어" },
  { value: "en", label: "English", prompt: "English" },
  { value: "ja", label: "日本語", prompt: "日本語" },
  { value: "zh", label: "中文", prompt: "简体中文" },
] as const;
export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number]["value"];

/** 말풍선 색 (채팅방 스타일). club: 아른 클럽 남작 이상 전용 말풍선 테마 (정책안 v2.8 2.5) */
export const BUBBLE_COLORS = [
  { value: "violet", label: "바이올렛", className: "bg-primary/15 ring-primary/25", club: false },
  { value: "pink", label: "핑크", className: "bg-pink-500/15 ring-pink-500/30", club: false },
  { value: "blue", label: "블루", className: "bg-sky-500/15 ring-sky-500/30", club: false },
  { value: "green", label: "그린", className: "bg-emerald-500/15 ring-emerald-500/30", club: false },
  { value: "amber", label: "앰버", className: "bg-amber-500/15 ring-amber-500/30", club: false },
  { value: "gray", label: "그레이", className: "bg-muted ring-border", club: false },
  { value: "gold", label: "골드 · 클럽", className: "bg-gradient-to-br from-amber-300/25 to-yellow-600/20 ring-amber-400/50", club: true },
  { value: "rose", label: "로즈 · 클럽", className: "bg-gradient-to-br from-rose-300/25 to-fuchsia-500/20 ring-rose-400/50", club: true },
] as const;

export const MEMORY_LIMITS = [
  { value: 20, label: "짧게 (최근 20개)" },
  { value: 40, label: "보통 (최근 40개)" },
  { value: 80, label: "길게 (최근 80개)" },
] as const;

/** Venice에 보내는 생각 수준 (lib/ai/venice-options.ts). 화면의 생각 단계(ThinkingEffort)는 lib/model-output.ts의 veniceThinking으로 바꾼다 */
export type ThinkingLevel = "none" | "low" | "medium" | "high";

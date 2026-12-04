/*
 * 사내 업무 플랫폼(AX)에 내보내는 표와 칸의 허용 목록. 읽기 길(GET·POST /api/internal/ax/data)이 이 목록만 본다.
 *
 * - AX_EXPORT에 없는 표는 나가지 않는다. 새 표를 만들면 여기(AX_EXPORT)나 아래(AX_WITHHELD) 중 한 곳에 꼭 적는다(tables.test.ts가 확인한다).
 * - omit: 어떤 설정에서도 내보내지 않는 칸. 대화 본문·프롬프트·메모 같은 사적 내용과 결제 키가 여기 든다.
 * - personal: 개인정보 칸. 환경 값 AX_SYNC_PERSONAL=on일 때만 나간다(처음에는 꺼 둔다. 받는 쪽이 따로 보관해 열람 명단에게만 보여 준다).
 * - derive: 본문 대신 내보내는 셈 칸(글자 수 등). 값은 SQL 식이고 요청에서 오지 않는다.
 * - 이름이 비밀 값 모양인 칸(AX_SECRET_COLUMN)은 목록과 상관없이 늘 막는다.
 */

export type AxTableRule = {
  omit?: readonly string[];
  personal?: readonly string[];
  derive?: Readonly<Record<string, { sql: string; type: string }>>;
};

/** 이름만으로 막는 비밀 칸: 토큰·비밀번호·해시·결제 키 */
export const AX_SECRET_COLUMN =
  /(^|_)(token|secret|password|passwd|nonce|salt|signature|credential|credentials|digest|hash|encrypted|otp)(_|$)|(^|_)(payment_key|bill_key|api_key|private_key)$/;

export const AX_EXPORT: Readonly<Record<string, AxTableRule>> = {
  // 회원. 이름·메일·생일 같은 개인정보는 personal로 가른다
  user: {
    omit: ["identity_hash"],
    personal: [
      "name",
      "email",
      "image",
      "bio",
      "birth_date",
      "gender",
      "preferred_gender",
      "preferred_pairing",
      "profile_detail",
      "suspend_reason",
      "deletion_reason",
    ],
  },
  adult_verifications: { omit: ["note"], personal: ["birth_year"] },
  search_logs: { personal: ["query"] },

  // 작품. 프롬프트·시나리오·로어북은 제작자의 창작물이라 내보내지 않는다
  characters: {
    omit: ["system_prompt", "system_template", "details", "scenarios", "keyword_books", "chat_settings", "voice", "review_note"],
  },
  categories: {},
  tags: {},
  character_tags: {},
  tag_requests: { omit: ["reason"] },
  character_updates: {},
  likes: {},
  follows: {},
  comments: { omit: ["content"], derive: { char_count: { sql: 'char_length("content")', type: "integer" } } },
  comment_likes: {},
  posts: { omit: ["content", "images"], derive: { char_count: { sql: 'char_length("content")', type: "integer" } } },
  post_likes: {},
  post_comments: { omit: ["content"], derive: { char_count: { sql: 'char_length("content")', type: "integer" } } },
  post_comment_likes: {},

  // 대화. 본문은 내보내지 않고 뼈대(누가·언제·어느 방·어느 모델·글자 수·쓴 드립)만 낸다
  personas: { omit: ["name", "description", "gender", "age"] },
  chat_rooms: { omit: ["title", "user_note", "memory_book", "style"] },
  messages: {
    omit: ["content", "variants", "meta", "attachments", "applied_memory_ids", "audio"],
    derive: { char_count: { sql: 'char_length("content")', type: "integer" } },
  },
  message_feedback: { omit: ["detail"] },
  image_generations: { omit: ["prompt", "negative_prompt", "url", "feedback"] },

  // 모델과 원가
  ai_models: {},
  image_models: {},
  venice_prices: {},
  ai_usage: {},

  // 드립·스타·결제
  point_transactions: {},
  point_history_corrections: {},
  point_lots: {},
  check_ins: {},
  spins: {},
  coupons: {},
  coupon_redemptions: {},
  referrals: {},
  orders: { omit: ["payment_key"] },
  order_refunds: { omit: ["result"] },
  user_passes: {},
  billing_cards: { omit: ["bill_key", "card_no", "cust_no", "mx_id"] },
  auto_recharges: {},
  star_transactions: {},
  creator_earnings: {},
  creator_grants: {},
  club_rewards: {},
  donations: { omit: ["message"] },
  payout_requests: { omit: ["note", "admin_note"] },
  user_badges: {},

  // 운영
  banners: {},
  home_sections: {},
  notices: {},
  dev_notes: {},
  dev_roadmap: {},
  reports: { omit: ["detail", "admin_note"] },
  feedback_threads: { omit: ["title"] },
  feedback_messages: { omit: ["body"] },
  admin_actions: {},
};

/** 내보내지 않는 표와 그 까닭 */
export const AX_WITHHELD: Readonly<Record<string, string>> = {
  session: "로그인 세션(토큰)",
  account: "소셜 계정 토큰·비밀번호",
  verification: "인증 코드",
  auth_rate_limit: "요청 제한 계수",
  rate_limits: "요청 제한 계수",
  identity_verifications: "본인확인 요청(공급자 비밀 값)",
  app_settings: "운영 설정",
  deleted_accounts: "탈퇴 이력(메일 해시)",
  beta_creator_recipients: "지급 대상 메일 해시",
  beta_creator_email_corrections: "지급 대상 메일 해시",
  storage_deletions: "파일 삭제 대기열",
  character_drafts: "작성 중인 작품",
  room_memories: "대화 기억 본문",
  user_notes: "이용자 노트 본문",
  chat_generations: "답변 생성 중간 기록(본문)",
  chat_room_events: "방 이벤트(본문)",
  notifications: "개인 알림 본문",
  feedback_attachments: "문의 첨부 파일",
  user_blocks: "이용자끼리의 차단",
  content_blocks: "이용자의 숨김 설정",
  dev_note_threads: "개발 노트 알림 연결",
  analytics_sessions: "방문 분석 원본(보관 기한 뒤 지움)",
  analytics_events: "방문 분석 원본(보관 기한 뒤 지움)",
  ax_read_log: "이 읽기 길의 접근 기록",
};

/** 개인정보 칸을 내보내는가. 근거가 확인되기 전에는 꺼 둔다 */
export const axPersonalEnabled = () => process.env.AX_SYNC_PERSONAL === "on";

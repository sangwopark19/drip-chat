/*
 * 사내 업무 플랫폼(AX)에 내보내는 표와 칸의 허용 목록. 읽기 길(GET·POST /api/internal/ax/data)이 이 목록만 본다.
 *
 * - AX_EXPORT에 없는 표는 나가지 않는다. 새 표를 만들면 여기(AX_EXPORT)나 아래(AX_WITHHELD) 중 한 곳에 꼭 적는다(read.test.ts가 확인한다).
 * - columns: 기본으로 내보낼 칸만 적는다. 새 칸은 검토해 추가하기 전까지 내보내지 않는다.
 * - personal: 개인정보 칸. 환경 값 AX_SYNC_PERSONAL=on일 때만 나간다(처음에는 꺼 둔다. 받는 쪽이 따로 보관해 열람 명단에게만 보여 준다).
 * - derive: 본문 대신 내보내는 셈 칸(글자 수 등). 값은 SQL 식이고 요청에서 오지 않는다.
 * - 이름이 비밀 값 모양인 칸(AX_SECRET_COLUMN)은 목록과 상관없이 늘 막는다.
 */

export type AxTableRule = {
  columns: readonly string[];
  personal?: readonly string[];
  derive?: Readonly<Record<string, { sql: string; type: string }>>;
};

/** 이름만으로 막는 비밀 칸: 토큰·비밀번호·해시·결제 키 */
export const AX_SECRET_COLUMN =
  /(^|_)(token|secret|password|passwd|nonce|salt|signature|credential|credentials|digest|hash|encrypted|otp)(_|$)|(^|_)(payment_key|bill_key|api_key|private_key)$/;

const CHAR_COUNT = { char_count: { sql: 'char_length("content")', type: "integer" } };

export const AX_EXPORT: Readonly<Record<string, AxTableRule>> = {
  // 회원. 이름·메일·생일 같은 개인정보는 personal로 가른다
  user: {
    columns: [
      "id", "email_verified", "role", "points", "stars", "creator_grade", "founding_status",
      "founding_since", "founding_cohort", "founding_miss_months", "club_tier", "club_best_tier", "club_grace", "supporter_badge",
      "last_active_at", "welcome_back_until", "welcome_back_notified_at", "representative_badge", "signup_ref", "marketing_consent", "last_notice_read_at",
      "suspended_until", "deletion_requested_at", "terms_agreed_at", "marketing_consent_at", "night_consent", "created_at", "updated_at",
    ],
    personal: ["name", "email", "image", "bio", "birth_date", "gender", "preferred_gender", "preferred_pairing", "profile_detail", "suspend_reason", "deletion_reason", "show_adult", "adult_verified", "adult_verified_at", "identity_provider", "notification_prefs", "referral_code"],
  },
  adult_verifications: {
    columns: ["id", "user_id", "status", "reviewed_by", "reviewed_at", "created_at"],
    personal: ["birth_year"],
  },
  search_logs: {
    columns: ["id", "user_id", "created_at"],
    personal: ["query"],
  },

  // 작품. 프롬프트·시나리오·로어북은 제작자의 창작물이라 내보내지 않는다
  characters: {
    columns: [
      "id", "creator_id", "world_id", "name", "category_id", "status", "visibility",
      "target_gender", "pairing", "is_adult", "is_official", "is_exclusive", "non_commercial", "moderation",
      "exclusive_since", "review_status", "recommended_model", "chat_count", "like_count", "comment_count", "published_at",
      "boost_until", "created_at", "updated_at",
    ],
  },
  categories: { columns: ["id", "name", "sort_order"] },
  tags: { columns: ["id", "name", "is_primary", "sort_order", "created_at"] },
  character_tags: { columns: ["character_id", "tag_id", "tagged_at", "entered_at", "sort_order"] },
  tag_requests: { columns: ["id", "user_id", "status", "created_at", "reviewed_at"] },
  character_updates: { columns: ["id", "character_id", "fields", "notified", "created_at"] },
  likes: { columns: ["user_id", "character_id", "created_at"] },
  follows: { columns: ["follower_id", "following_id", "created_at"] },
  comments: {
    columns: ["id", "character_id", "user_id", "parent_id", "pinned", "like_count", "donation_amount", "edited_at", "created_at"],
    derive: CHAR_COUNT,
  },
  comment_likes: { columns: ["user_id", "comment_id", "created_at"] },
  posts: {
    columns: ["id", "author_id", "is_adult", "pinned", "moderation", "like_count", "comment_count", "created_at", "updated_at"],
    derive: CHAR_COUNT,
  },
  post_likes: { columns: ["user_id", "post_id", "created_at"] },
  post_comments: {
    columns: ["id", "post_id", "user_id", "like_count", "created_at"],
    derive: CHAR_COUNT,
  },
  post_comment_likes: { columns: ["user_id", "comment_id", "created_at"] },

  // 대화. 본문은 내보내지 않고 뼈대(누가·언제·어느 방·어느 모델·글자 수·쓴 드립)만 낸다
  personas: { columns: ["id", "user_id", "is_default", "created_at", "updated_at"] },
  chat_rooms: {
    columns: [
      "id", "user_id", "character_id", "scenario_index", "persona_id", "memory_book_auto", "memory_book_until",
      "detailed_memory", "memory_chunks", "story_mode", "impersonation", "images_enabled", "auto_image", "inline_images",
      "lorebook_limit", "branched_from", "model_id", "message_count", "last_message_at", "event_seq", "created_at",
      "updated_at",
    ],
  },
  messages: {
    columns: ["id", "room_id", "role", "model_id", "cost", "paid_cost", "edited_at", "created_at"],
    derive: CHAR_COUNT,
  },
  message_feedback: { columns: ["message_id", "user_id", "rating", "model_id", "created_at"] },
  image_generations: {
    columns: [
      "id", "user_id", "character_id", "room_id", "model_id", "aspect_ratio", "batch_id",
      "message_id", "cost", "rating", "is_adult", "created_at",
    ],
  },

  // 모델과 원가
  ai_models: {
    columns: [
      "id", "name", "description", "tier", "cost", "enabled", "is_default",
      "supports_reasoning", "context_tokens", "max_output_tokens", "badge", "list_cost", "early_tier", "early_until",
      "sort_order", "created_at", "updated_at",
    ],
  },
  image_models: {
    columns: [
      "id", "name", "description", "cost", "enabled", "is_default", "sizing",
      "aspect_ratios", "allows_adult", "sort_order", "created_at", "updated_at",
    ],
  },
  venice_prices: { columns: ["model_id", "type", "pricing", "created_at", "updated_at"] },
  ai_usage: {
    columns: [
      "id", "user_id", "room_id", "character_id", "message_id", "kind", "model_id",
      "prompt_tokens", "cached_read_tokens", "cache_write_tokens", "completion_tokens", "units", "usd_cost", "cost_source",
      "charged_drips", "paid_drips", "ok", "created_at",
    ],
  },

  // 드립·스타·결제
  point_transactions: { columns: ["id", "user_id", "amount", "bonus_amount", "balance_after", "type", "character_id", "created_at"] },
  point_history_corrections: { columns: ["transaction_id", "display_balance_after"] },
  point_lots: {
    columns: [
      "id", "user_id", "kind", "amount", "remaining", "source", "order_id",
      "reward_order_id", "expires_at", "expired_remaining", "expiry_notified_at", "lapsed_at", "created_at",
    ],
  },
  check_ins: { columns: ["user_id", "day", "reward", "plus", "created_at"] },
  free_reply_uses: { columns: ["user_id", "generation_id", "day", "model_id", "created_at"] },
  spins: { columns: ["user_id", "day", "reward", "created_at"] },
  coupons: {
    columns: [
      "code", "title", "kind", "reward", "max_bonus", "bonus_expires_days", "max_redemptions",
      "redeemed_count", "starts_at", "ends_at", "active", "created_at",
    ],
  },
  coupon_redemptions: { columns: ["code", "user_id", "created_at", "used_at", "order_id", "bonus"] },
  referrals: { columns: ["referee_id", "referrer_id", "created_at", "rewarded_at", "fan_until"] },
  orders: {
    columns: [
      "id", "user_id", "kind", "product_id", "order_name", "amount", "refunded_amount",
      "status", "provider", "method", "auto", "bonus_amount", "paid_at", "created_at",
      "updated_at",
    ],
  },
  order_refunds: {
    columns: [
      "id", "order_id", "admin_id", "mode", "status", "previous_amount", "amount",
      "fee", "pass_id", "created_at", "updated_at",
    ],
  },
  user_passes: {
    columns: [
      "id", "user_id", "product_id", "kind", "order_id", "starts_at", "expires_at",
      "refund_held", "canceled_at", "created_at",
    ],
  },
  billing_cards: {
    columns: [
      "id", "user_id", "provider", "status", "issuer", "check_card", "agreed_at",
      "registered_at", "created_at", "updated_at",
    ],
  },
  auto_recharges: { columns: ["user_id", "enabled", "threshold", "product_id", "last_charged_at", "fail_count", "created_at", "updated_at"] },
  star_transactions: { columns: ["id", "user_id", "amount", "balance_after", "type", "character_id", "order_id", "created_at"] },
  creator_earnings: { columns: ["day", "character_id", "creator_id", "paid_spent", "bonus_spent", "rate_bp", "chats", "stars", "created_at"] },
  creator_grants: { columns: ["character_id", "kind", "creator_id", "stars", "created_at"] },
  club_rewards: { columns: ["user_id", "key", "amount", "created_at"] },
  donations: { columns: ["id", "from_user_id", "to_user_id", "character_id", "amount", "stars", "created_at"] },
  payout_requests: { columns: ["id", "user_id", "stars", "withholding", "net", "status", "created_at", "processed_at"] },
  user_badges: { columns: ["user_id", "badge_id", "earned_at"] },

  // 운영
  banners: { columns: ["id", "label", "title", "subtitle", "tags", "type", "starts_at", "ends_at", "sort_order", "active", "created_at"] },
  home_sections: { columns: ["id", "title", "kind", "sort_order", "active", "created_at"] },
  notices: { columns: ["id", "category", "title", "body", "pinned", "published", "published_at", "created_at", "updated_at"] },
  dev_notes: { columns: ["id", "title", "summary", "items", "published", "published_at", "discord_posted_at", "created_at", "updated_at"] },
  dev_roadmap: { columns: ["id", "title", "description", "status", "requested", "visible", "sort_order", "created_at", "updated_at"] },
  reports: { columns: ["id", "reporter_id", "target_type", "target_id", "status", "handled_by", "handled_at", "created_at"] },
  feedback_threads: { columns: ["id", "owner_id", "category", "status", "created_at", "updated_at"] },
  feedback_messages: { columns: ["id", "thread_id", "author_id", "staff", "created_at"] },
  admin_actions: { columns: ["id", "admin_id", "target_type", "created_at"] },
};

/** 내보내지 않는 표와 그 까닭 */
export const AX_WITHHELD: Readonly<Record<string, string>> = {
  saju_profiles: "회원이 저장한 태어난 시각과 사주 결과",
  fortune_daily_totals: "새해 운세 일별 합계(내보낼지 정하지 않음)",
  mobile_environment: "앱 영역·설치·인증·연령·세션",
  mobile_accounts: "앱 영역·설치·인증·연령·세션",
  mobile_installs: "앱 영역·설치·인증·연령·세션",
  mobile_sessions: "앱 영역·설치·인증·연령·세션",
  mobile_secrets: "앱 영역·설치·인증·연령·세션",
  mobile_tickets: "앱 영역·설치·인증·연령·세션",
  consent_events: "이용자별 동의·수신처와 이력",
  consent_heads: "이용자별 동의·수신처와 이력",
  consent_manifests: "이용자별 동의·수신처와 이력",
  work_versions: "비공개 작품 설정·심사와 에셋",
  version_assets: "비공개 작품 설정·심사와 에셋",
  mobile_review_decisions: "비공개 작품 설정·심사와 에셋",
  mobile_scene_intents: "대화·접근 이력과 검사 결과",
  mobile_message_checks: "대화·접근 이력과 검사 결과",
  room_classifications: "대화·접근 이력과 검사 결과",
  room_positions: "대화·접근 이력과 검사 결과",
  mobile_turn_commands: "대화·접근 이력과 검사 결과",
  mobile_media_payloads: "대화 파생 이미지·음성·추천 답변",
  mobile_media_pending: "미디어 예약·한도·환불 원장",
  mobile_covers: "미공개 표지와 원본 소유자",
  store_inbox: "스토어 통지와 거래 대조",
  oauth_revocations: "연동 철회 토큰과 재시도 정보",
  apple_login_state: "Apple 로그인과 이메일 전달 상태",
  mobile_media_jobs: "대화·접근 이력과 검사 결과",
  mobile_media_receipts: "대화·접근 이력과 검사 결과",
  message_cases: "사건 사본·열람 감사",
  evidence_audit: "사건 사본·열람 감사",
  store_adjustments: "지급·취소·거래별 원장",
  store_events: "지급·취소·거래별 원장",
  store_orders: "지급·취소·거래별 원장",
  store_transactions: "지급·취소·거래별 원장",
  payout_allocations: "지급·취소·거래별 원장",
  financial_effects: "지급·취소·거래별 원장",
  lot_entries: "지급·취소·거래별 원장",
  mobile_deliveries: "기기 연결과 광고·알림 수신 정보",
  push_devices: "기기 연결과 광고·알림 수신 정보",
  push_preferences: "기기 연결과 광고·알림 수신 정보",
  mobile_push_follows: "기기 연결과 광고·알림 수신 정보",
  ai_budgets: "앱 운영·비용 예약",
  ai_calls: "앱 운영·비용 예약",
  mobile_controls: "앱 운영·비용 예약",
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
  guest_chats: "비회원 체험 대화 본문과 임시 접근 정보",
  chat_generations: "답변 생성 중간 기록(본문)",
  chat_charge_reservations: "미확정 대화의 차감 묶음과 복구 정보",
  chat_room_events: "방 이벤트(본문)",
  notifications: "개인 알림 본문",
  feedback_attachments: "문의 첨부 파일",
  user_blocks: "이용자끼리의 차단",
  content_blocks: "이용자의 숨김 설정",
  dev_note_threads: "개발 노트 알림 연결",
  ad_cost_syncs: "광고비 수집 상태와 연동 인증 정보",
  ad_daily_costs: "광고 소재별 지출 내역",
  ad_guest_trials: "방문과 체험 전환의 연결 정보",
  social_callback_counts: "인증 제공자 오류·복귀 진단",
  reader_daily: "재방문 집계(관리자 화면에서 확인)",
  talk_opinions: "대화 의견 집계(관리자 화면에서 확인)",
  return_reminders: "재방문 메일 발송 이력과 수신 거부 주소",
  analytics_sessions: "방문 분석 원본(보관 기한 뒤 지움)",
  analytics_events: "방문 분석 원본(보관 기한 뒤 지움)",
  refund_requests: "환불 신청 사유와 답변",
  site_event_revisions: "이벤트 편집 이력과 내부 메모",
  site_events: "미공개 이벤트와 혜택 설정",
  speech_reservations: "음성 합성 예약 토큰과 차감 정보",
  worlds: "세계관 프롬프트와 로어북",
  ax_read_log: "이 읽기 길의 접근 기록",
};

/** 개인정보 칸을 내보내는가. 근거가 확인되기 전에는 꺼 둔다 */
export const axPersonalEnabled = () => process.env.AX_SYNC_PERSONAL === "on";

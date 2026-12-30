import { cache } from "react";
import { eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { DEFAULT_ADULT_CONTENT_LEVEL, parseAdultContentLevel, type AdultContentLevel } from "@/lib/adult-content";
import { createMemo, oneAtATime } from "@/lib/dev-notes/memo";
import type { Executor } from "@/lib/points";
import {
  DEFAULT_ATTENDANCE_BONUSES,
  DEFAULT_ROULETTE_SLOTS,
  DEFAULT_STEP_UP_RATES,
  FREE_REPLIES_MAX,
  parseAttendanceBonuses,
  parseRouletteSlots,
  parseStepUpRates,
  type AttendanceBonus,
  type RouletteSlot,
  type StepUpRate,
} from "@/lib/rewards-config";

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
   * 기본은 Grok Imagine Edit 한 개이며 대체 모델은 운영자가 지정한 경우에만 쓴다.
   */
  chatImageEditModel: "grok-imagine-edit",
  chatImageEditFallback: "",
  /**
   * 참조 편집으로 그리는 장면 이미지 1장 정가(드립). 장면 이미지 모델 가격은 AI 이미지 화면과 같이 쓰므로 따로 둔다.
   * 편집 모델 교체와 무관하게 기존 정가와 자동 생성 할인율을 유지한다.
   */
  chatImageEditCost: 230,
  /**
   * 성인 대화(성인 인증 + 성인 캐릭터) 장면 이미지 모델: 노출·성행위까지 그대로 그리는 무검열 모델. 비우면 끈다.
   * 방에서 본문 장면 이미지(chat_rooms.inline_images, 새 방은 꺼짐)를 켜면 대화 모델이 답변 중 이미지 자리(<image scene/>)를 고르고 그 자리에 자동으로 그린다.
   * 2026-11-02 정책안 v2.8에서 성인 본문 이미지(qwen-image-3)를 쓰지 않기로 해 기본은 비운다(관리자 설정에서 다시 고를 수 있다).
   */
  chatAdultImageModel: "",
  /**
   * 성인 콘텐츠 수위(adult-content.ts): explicit(노골적) | standard(일반, 결제대행사 계약 기준).
   * 성인 대화의 묘사 규칙, 성인 장면 이미지, 세이프 모드, 성인 전용 이미지 모델을 함께 정한다. 관리자 화면에서만 바꾼다(saveAdultContentLevel).
   */
  adultContentLevel: DEFAULT_ADULT_CONTENT_LEVEL,
  /**
   * 성인 콘텐츠 노출(adult-content.ts). 끄면 성인 인증·성인작 보기와 관계없이 모든 이용자에게 성인 캐릭터·게시글과
   * '짜릿한 19' 탭·세이프티 필터 메뉴를 숨기고 새 성인 캐릭터·게시글 등록을 막는다(카드사 심사 대응). 데이터는 지우지 않아 다시 켜면 그대로 돌아온다.
   * 관리자 화면에서만 바꾼다(saveAdultContentVisible).
   */
  adultContentVisible: true,
  /**
   * 웹 단건 결제에서 여는 결제수단(lib/pay-methods.ts, "toss.kakaopay:all,…"). 비우면 퍼스트페이 카드만 받는다.
   * 결제사 키는 환경 변수에 있고, 여기서는 누구에게 여는지만 정한다. 관리자 화면에서만 바꾼다(savePayRoutes).
   */
  payRoutes: "",
  /** 신규 가입 보너스 지급 여부 */
  signupBonusEnabled: true,
  /**
   * 오늘의 룰렛(하루 1회 보너스 추첨). 출시 조건은 무상 지급을 가입·출석 기본 보상만으로 잡아 기본은 끈다.
   * 칸은 "금액:상대 확률"을 쉼표로 구분한다(rewards-config.ts).
   */
  rouletteEnabled: false,
  rouletteSlots: DEFAULT_ROULETTE_SLOTS,
  /**
   * 누적 출석 보너스: 시작일(checkinAttendanceFrom, YYYY-MM-DD, KST)부터 출석한 날마다 28칸 판에 도장을 찍고, 정한 칸에서 더 준다("도장 번호:보너스").
   * 하루 빠져도 이어진다. 시작일이 비어 있거나 아직 오지 않았으면 켜도 지급하지 않는다. 시작일을 바꾸면 모두 1칸부터 다시 시작한다.
   */
  checkinAttendanceEnabled: false,
  checkinAttendanceBonuses: DEFAULT_ATTENDANCE_BONUSES,
  checkinAttendanceFrom: "",
  /** 그날 첫 대화를 보내면 출석으로 인정한다(lib/attendance.ts). 버튼 출석과 보상이 같고 하루 한 번뿐이다. 기본은 끈다 */
  chatAttendanceEnabled: false,
  /**
   * 출석한 날 정해진 모델의 답변을 하루 몇 번까지 기본 차감 없이 준다(lib/free-replies.ts). 크라운이 아니라 횟수라 지갑에 섞이지 않고 KST 자정에 사라진다.
   * 모델을 비우거나 횟수가 0이면 끈다.
   */
  attendanceFreeModel: "",
  attendanceFreeReplies: 0,
  /**
   * 충전 스텝업(정책안 v2.8 E3): 이달(KST) n번째 충전부터 결제 금액의 %를 보너스로 더 준다("n번째:%").
   * 상품 보너스와 합쳐 결제 금액의 BONUS_TOTAL_CAP(25%)을 넘지 않는다. 기본은 끈다.
   */
  chargeStepUpEnabled: false,
  chargeStepUpRates: DEFAULT_STEP_UP_RATES,
  /**
   * 첫 충전 혜택: 직접 충전한 적이 없는 계정의 소액 상품(FIRST_CHARGE_GIFT_PRODUCTS)을 쿠폰 없이 한 번 2배로 준다(lib/coupon-gifts.ts).
   * 받아 둔 충전 2배 쿠폰이 있으면 쿠폰만 보인다. 시작일(YYYY-MM-DD, KST)을 비우면 켜자마자 시작한다. 기본은 끈다.
   */
  firstChargeGiftEnabled: false,
  firstChargeGiftFrom: "",
  /**
   * 파운딩 제작자 선착순 모집 마감일(YYYY-MM-DD, KST). 이날까지 캐릭터를 처음 전체 공개한 제작자를 foundingCap명까지 받는다(lib/founding.ts).
   * 비우면 자동 모집을 하지 않는다(클로즈베타 1기는 운영자가 일괄 지급 화면에서 지정). 정책안 v2.8: 정식 출시 후 90일, 300명(가정).
   */
  foundingEnrollUntil: "",
  foundingCap: 300,
  /** 파운딩 유지 판정을 마친 달(YYYY-MM). 일일 cron이 매월 1일 한 번만 판정하게 한다 */
  foundingCheckedMonth: "",
  /**
   * 첫 공개 지원금 대상 공개 기간(YYYY-MM-DD, KST, lib/creator-grants.ts). 둘 다 있어야 지급한다(정책안: 출시 후 90일).
   * 비우면 지급하지 않는다.
   */
  firstPublishGrantFrom: "",
  firstPublishGrantUntil: "",
  /** 아른 클럽 월간 심사·페이백을 마친 달(YYYY-MM, lib/club.ts) */
  clubCheckedMonth: "",
  /** 페이백 위크(정책안 v2.8 E2) 기간(YYYY-MM-DD, KST). 이 기간 결제분은 자작 이상 페이백 2배. 비우면 없음 */
  paybackWeekStart: "",
  paybackWeekEnd: "",
  /** 웰컴백(E6): 14일 이상 미접속 뒤 돌아오면 3일 출석 보상 2배, 마케팅 수신 동의자에게 복귀 알림 메일 1회. 기본은 끈다 */
  welcomeBackEnabled: false,
  /**
   * 재방문 메일 실험(lib/return-mail.ts): 마케팅 수신에 동의한 회원에게 저녁 8시에 대화방으로 돌아올 링크를 보낸다.
   * 가입 다음 날 돌아오지 않은 회원의 절반은 보내지 않고 비교한다. 켜면 무료 답변을 다 쓴 화면에 메일 신청 버튼도 보인다. 기본은 끈다.
   */
  returnMailEnabled: false,
  /** 기념일 카드(E8): 가입 N주년, 캐릭터와 대화 100일·365일 알림 */
  anniversaryEnabled: true,
  /** 아른 새해 운세(/fortune). 켜도 기간(lib/fortune/shared.ts)에만 열리고, 꺼 두면 관리자만 미리 본다 */
  fortuneEnabled: false,
  /** 탐색 탭 줄 맨 끝에 고정할 이벤트 태그 이름 (예: 순애). 비우면 고정 탭이 없다. 관리자 '태그' 화면에서 바꾼다(savePinnedTag) */
  pinnedTag: "",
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

/** 여러 설정을 한 번의 조회로 읽는다 */
export async function getSettings<K extends SettingKey>(keys: readonly K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const rows = await db.select().from(appSettings).where(inArray(appSettings.key, [...keys]));
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(
    keys.map((k) => {
      const v = map.get(k);
      return [k, typeof v === typeof SETTING_DEFAULTS[k] ? v : SETTING_DEFAULTS[k]];
    }),
  ) as { [P in K]: SettingValue<P> };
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

/** executor에 트랜잭션을 넘기면 다른 기록(관리자 조치 기록 등)과 함께 저장된다. */
export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>, executor: Executor = db) {
  await executor
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

/** 월 단위 작업이 이 달 처음 실행되면 처리할 수 있는 날(KST 1~3일). 1일 실행이 실패하면 3일까지 다음 일일 cron이 다시 맡는다 */
export const MONTHLY_RUN_DAYS = 3;

/**
 * 월 단위 작업(파운딩 유지 판정 등)을 이 달 처음 한 번만 맡는다. 맡았으면 true.
 * 작업과 같은 트랜잭션(executor)에서 부르면, 작업이 실패해 되돌아갈 때 '이 달 처리함' 표시도 함께 되돌아가 다시 시도할 수 있다.
 */
export async function claimMonthlyRun(key: "foundingCheckedMonth" | "clubCheckedMonth", month: string, executor: Executor = db) {
  const rows = await executor
    .insert(appSettings)
    .values({ key, value: month })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: month }, setWhere: sql`${appSettings.value} <> ${JSON.stringify(month)}::jsonb` })
    .returning({ key: appSettings.key });
  return rows.length > 0;
}

/** 탐색 탭·회원 조회·비회원 대화가 요청 안에서 같은 노출 설정을 한 번만 읽는다. 요청 간에는 공유하지 않는다. */
export const discoverSettings = cache(async () => {
  await connection();
  return getSettings(["pinnedTag", "adultContentVisible", "signupBonusEnabled"]);
});

/**
 * 탐색 탭 줄의 고정 태그·성인 탭 표시용 값. 탭은 모든 탐색 화면(크롤러 포함)이 그리므로 인스턴스에서 15초 기억한다.
 * 표시만 정하며 성인 콘텐츠 접근 판단에는 쓰지 않는다(isAdultContentVisible). 조회가 실패하면 두 탭을 숨긴다.
 */
export const discoverTabsMemo = createMemo(oneAtATime(() => getSettings(["pinnedTag", "adultContentVisible"])), {
  ttlMs: 15_000,
  failTtlMs: 5_000,
  fallback: { pinnedTag: "", adultContentVisible: false },
  label: "discover tabs",
});

export async function isAdultContentVisible(): Promise<boolean> {
  return (await discoverSettings()).adultContentVisible;
}

/** 성인 콘텐츠 수위. 저장된 값이 없거나 알 수 없는 값이면 기본값(노골적 수위)이다. */
export async function getAdultContentLevel(): Promise<AdultContentLevel> {
  return parseAdultContentLevel(await getSetting("adultContentLevel"));
}

/**
 * 리워드 운영 값. 꺼져 있거나 저장된 값을 읽을 수 없으면 룰렛은 null(운영 안 함), 충전 스텝업은 빈 목록이다. 출석은 attendanceRules를 쓴다.
 */
export async function rewardSettings(): Promise<{ roulette: RouletteSlot[] | null; stepUpRates: StepUpRate[] }> {
  const s = await getSettings([
    "rouletteEnabled",
    "rouletteSlots",
    "chargeStepUpEnabled",
    "chargeStepUpRates",
  ]);
  const slots = s.rouletteEnabled ? parseRouletteSlots(s.rouletteSlots) : null;
  const stepUp = s.chargeStepUpEnabled ? parseStepUpRates(s.chargeStepUpRates) : null;
  return {
    roulette: slots?.ok ? slots.value : null,
    stepUpRates: stepUp?.ok ? stepUp.value : [],
  };
}

export type AttendanceRules = {
  /** 28칸 도장판. 운영하지 않거나 시작일 전이면 null */
  stamps: { from: string; bonuses: AttendanceBonus[] } | null;
  /** 그날 첫 대화를 출석으로 인정한다 */
  byChat: boolean;
  /** 출석한 날의 무료 답변. 운영하지 않으면 null */
  free: { modelId: string; limit: number } | null;
};

/** 출석 운영 값. day는 KST 오늘(YYYY-MM-DD)이다 */
export async function attendanceRules(day: string): Promise<AttendanceRules> {
  const s = await getSettings([
    "checkinAttendanceEnabled",
    "checkinAttendanceBonuses",
    "checkinAttendanceFrom",
    "chatAttendanceEnabled",
    "attendanceFreeModel",
    "attendanceFreeReplies",
  ]);
  const from = s.checkinAttendanceFrom;
  const bonuses = s.checkinAttendanceEnabled && /^\d{4}-\d{2}-\d{2}$/.test(from) && from <= day ? parseAttendanceBonuses(s.checkinAttendanceBonuses) : null;
  const limit = Math.min(FREE_REPLIES_MAX, Math.floor(s.attendanceFreeReplies));
  return {
    stamps: bonuses?.ok ? { from, bonuses: bonuses.value } : null,
    byChat: s.chatAttendanceEnabled,
    free: s.attendanceFreeModel && limit > 0 ? { modelId: s.attendanceFreeModel, limit } : null,
  };
}

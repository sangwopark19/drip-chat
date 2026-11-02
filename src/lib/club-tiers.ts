/*
 * 아른 클럽(이용자 멤버십, 정책안 v2.8 2.4~2.6). 최근 90일 실결제액으로 등급을 정한다. DB를 쓰지 않아 화면에서도 import할 수 있다.
 * 지급·심사는 lib/club.ts. 결제 등급은 본인에게만 보이고, 다른 이용자에게는 동의한 사람만 '서포터' 배지 하나로 보인다.
 *
 * - payback: 지난달 실결제액 대비 월간 페이백(보너스 드립). 공작·대공은 시작값(목표 7%·10%는 매출 잠식을 본 뒤 올린다).
 * - checkinBonus: 출석할 때마다 더하는 보너스 드립. promotion: 처음 그 등급이 됐을 때 1회. birthday: 생일(프로필 생년월일)에 연 1회.
 * - freeImages: 매달 대화 장면 이미지 무료 장수. earlyAccess: 신규 모델·기능 선체험(백작+). exclusivePreview: 신규 프리미엄 모델 독점 선공개(후작+).
 * - 대공은 초청제(운영 심사)라 결제액으로 자동 승급하지 않는다(참고 900만 원).
 */

export const CLUB_TIERS = [
  { id: "knight", label: "기사", min: 0, payback: 0, checkinBonus: 0, promotion: 0, birthday: 0, freeImages: 0, earlyAccess: false, exclusivePreview: false },
  { id: "baron", label: "남작", min: 10_000, payback: 0.01, checkinBonus: 20, promotion: 1_000, birthday: 500, freeImages: 0, earlyAccess: false, exclusivePreview: false },
  { id: "viscount", label: "자작", min: 100_000, payback: 0.02, checkinBonus: 50, promotion: 3_000, birthday: 1_000, freeImages: 10, earlyAccess: false, exclusivePreview: false },
  { id: "earl", label: "백작", min: 300_000, payback: 0.03, checkinBonus: 100, promotion: 10_000, birthday: 3_000, freeImages: 30, earlyAccess: true, exclusivePreview: false },
  { id: "marquis", label: "후작", min: 1_000_000, payback: 0.05, checkinBonus: 200, promotion: 30_000, birthday: 10_000, freeImages: 100, earlyAccess: true, exclusivePreview: true },
  { id: "duke", label: "공작", min: 3_000_000, payback: 0.05, checkinBonus: 300, promotion: 100_000, birthday: 30_000, freeImages: 300, earlyAccess: true, exclusivePreview: true },
  { id: "archduke", label: "대공", min: 9_000_000, payback: 0.07, checkinBonus: 500, promotion: 300_000, birthday: 50_000, freeImages: 1_000, earlyAccess: true, exclusivePreview: true },
] as const;

export type ClubTierId = (typeof CLUB_TIERS)[number]["id"];
export type ClubTier = (typeof CLUB_TIERS)[number];

/** 최근 며칠의 실결제액으로 등급을 정하는지 */
export const CLUB_WINDOW_DAYS = 90;
/** 클럽 보상(보너스 드립) 유효기간(일). 이용약관에도 같은 값을 보여 준다 */
export const CLUB_BONUS_DAYS = 30;
/** 초청제라 결제액으로 오르지 않는 등급 */
export const INVITE_ONLY_TIER: ClubTierId = "archduke";
/** 페이백 위크(E2) 동안 페이백 배수와 대상 최소 등급 */
export const PAYBACK_WEEK_MULTIPLIER = 2;
export const PAYBACK_WEEK_MIN_TIER: ClubTierId = "viscount";
/** 시그니처 위크(E12)·독점 선공개를 받는 최소 등급 */
export const EXCLUSIVE_PREVIEW_MIN_TIER: ClubTierId = "marquis";

/** 등급 순서 (기사 0 … 대공 6) */
export function tierIndex(id: string) {
  const i = CLUB_TIERS.findIndex((t) => t.id === id);
  return i < 0 ? 0 : i;
}

export function tierInfo(id: string): ClubTier {
  return CLUB_TIERS[tierIndex(id)];
}

/** 최근 90일 실결제액으로 오를 수 있는 등급 (대공은 초청제라 공작까지) */
export function tierForAmount(amount: number): ClubTierId {
  let result: ClubTierId = "knight";
  for (const t of CLUB_TIERS) {
    if (t.id === INVITE_ONLY_TIER) continue;
    if (amount >= t.min) result = t.id;
  }
  return result;
}

/** 다음 등급과 남은 결제액 (마이페이지 한정 표시, 푸시 없음). 공작 이상이면 null */
export function nextTier(id: string, amount: number) {
  const next = CLUB_TIERS[tierIndex(id) + 1];
  if (!next || next.id === INVITE_ONLY_TIER) return null;
  return { tier: next, remaining: Math.max(0, next.min - amount) };
}

/** 등급 이상인지 */
export function atLeast(id: string, min: ClubTierId) {
  return tierIndex(id) >= tierIndex(min);
}

/** ICONS 결합 오프라인 혜택(정책안 2.6) — 화면 안내용. 운영은 아이콘스 MOU에 따라 별도로 한다 */
export const CLUB_OFFLINE_PERKS: { label: string; from: ClubTierId; note?: Partial<Record<ClubTierId, string>> }[] = [
  { label: "팝업스토어 사전예약 우선권", from: "viscount" },
  { label: "팝업 얼리 입장", from: "earl" },
  { label: "팝업 VIP 프리오픈 나이트 (동반 1인)", from: "marquis" },
  { label: "팝업 한정 굿즈 선구매", from: "marquis" },
  { label: "공연·팬미팅 선예매", from: "earl" },
  { label: "공연 초대석", from: "marquis", note: { marquis: "연 1회 1매", duke: "연 2회 2매", archduke: "전 공연 2매" } },
  { label: "리허설 관람·백스테이지 투어", from: "duke" },
  { label: "연말 시그니처 갈라 (공연+디너)", from: "duke", note: { duke: "추첨 초대", archduke: "초대" } },
  { label: "공연·팝업 크레딧 이름 표기 / 내 캐릭터 카메오", from: "archduke" },
];

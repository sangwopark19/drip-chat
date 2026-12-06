import { DONATION_HIGH_GRADES, DONATION_STAR_RATE, DONATION_STAR_RATE_HIGH } from "@/lib/config";

/*
 * 제작자 등급·배분율 (DB를 쓰지 않아 화면·정책 문서에서도 import할 수 있다). 정산·등급 갱신은 lib/creator.ts.
 *
 * 2026-11 정책안 v2.8(ADR-0003): 등급 이름이 한 칸씩 위로 옮겨 가고(새싹 → 루키 …) 배분율을 올렸다. 저장된 등급 ID(user.creator_grade)는
 * 그대로 두고 이름·배분율만 바꾼다(ID를 바꾸면 마이그레이션 뒤 이전 코드가 등급을 못 읽어 0%로 정산한다).
 *
 * 2026-11-05 다른 신생 등급제에 맞춰 조율했다(docs/benefit-creator-policy.md 5장): 루키 10%는 그대로,
 * 그 위는 +2%p 간격(10·12·14·16·18%, 위아래 1.8배), 팔로워 기준은 베스트 1,000 → 300·파트너 10,000 → 1,000, 아른 온리 +12 → +6%p.
 */

export const CREATOR_GRADES = [
  { id: "none", label: "미획득", characters: 0, paidChats: 0, followers: 0, rate: 0 },
  { id: "sprout", label: "루키", characters: 1, paidChats: 0, followers: 0, rate: 0.1 },
  { id: "rookie", label: "라이징", characters: 3, paidChats: 1_000, followers: 10, rate: 0.12 },
  { id: "rising", label: "스타", characters: 5, paidChats: 10_000, followers: 100, rate: 0.14 },
  { id: "star", label: "베스트", characters: 10, paidChats: 100_000, followers: 300, rate: 0.16 },
  { id: "legend", label: "파트너", characters: 20, paidChats: 1_000_000, followers: 1_000, rate: 0.18 },
  { id: "official", label: "오리지널", characters: 0, paidChats: 0, followers: 0, rate: 0.18 },
] as const;

export type CreatorGradeId = (typeof CREATOR_GRADES)[number]["id"];

/** 신작 런칭 부스트 기간(일): 운영자가 주간 선정으로 켜면 홈 '신작 부스트' 섹션에 보인다 */
export const BOOST_DAYS = 14;

/** 단독 공개(아른 온리) 작품 가산 배분율 */
export const EXCLUSIVE_BONUS_RATE = 0.06;
/** 단독 공개 작품의 공개 후 EXCLUSIVE_NEW_DAYS일 동안 더하는 신작 가산 */
export const EXCLUSIVE_NEW_BONUS_RATE = 0.05;
export const EXCLUSIVE_NEW_DAYS = 30;
/** 파운딩 제작자 가산 배분율 (lib/founding.ts) */
export const FOUNDING_BONUS_RATE = 0.03;
/** 클로즈베타 제작자 기수. 모집 때 '서비스 운영하는 동안 계속 적용'을 약속해 활동 조건 없이 가산한다. */
export const CLOSED_BETA_COHORT = 1;

/**
 * 대화 수익 배분율에 파운딩 가산(+3%p)을 붙이는지. 활동 중이면 붙이고, 클로즈베타 제작자는 휴식 중이어도 붙인다.
 * 박탈(revoked)과 대상 아님('')은 붙이지 않는다.
 */
export function hasFoundingRateBonus(status: string, cohort: number | null) {
  return status === "active" || (status === "resting" && cohort === CLOSED_BETA_COHORT);
}
/** 후원 배분율: 베스트(star) 등급 이상 85%, 그 밖 80% (lib/config.ts) */
export function donationRate(grade: string) {
  return DONATION_HIGH_GRADES.includes(grade) ? DONATION_STAR_RATE_HIGH : DONATION_STAR_RATE;
}

/**
 * 작품의 공개 시각(characters.published_at). 처음 전체 공개될 때 한 번만 찍고 이후에는 바꾸지 않는다.
 * 비공개·링크 공개로 등록해 둔 동안은 비워 두어, 신작 가산·첫 공개 지원금·신작 목록을 실제 전체 공개일부터 센다.
 * 비공개로 돌렸다 다시 열어도 처음 시각을 유지해, 공개 범위를 바꿔 신작 기간을 늘릴 수 없다.
 */
export function firstPublicAt(current: Date | null, fullyPublic: boolean, now: Date) {
  return current ?? (fullyPublic ? now : null);
}

/**
 * 하루 정산에 적용하는 배분율: 등급 + 단독 공개 +6%p(전체 공개 후 30일은 +5%p 더) + 파운딩 +3%p(hasFoundingRateBonus).
 * day는 정산하는 KST 날짜, publishedAt은 처음 전체 공개한 시각(firstPublicAt)이다.
 */
export function creatorRate(input: { grade: string; isExclusive: boolean; publishedAt: Date | null; founding: boolean; day: string }) {
  let rate = gradeInfo(input.grade).rate;
  if (input.grade === "none") return 0;
  if (input.isExclusive) {
    rate += EXCLUSIVE_BONUS_RATE;
    // 정산하는 날(KST)이 끝나는 시각 기준으로 공개 후 날수를 센다.
    const end = new Date(`${input.day}T00:00:00+09:00`).getTime() + 86_400_000;
    if (input.publishedAt && end - input.publishedAt.getTime() <= EXCLUSIVE_NEW_DAYS * 86_400_000) rate += EXCLUSIVE_NEW_BONUS_RATE;
  }
  if (input.founding) rate += FOUNDING_BONUS_RATE;
  return Math.round(rate * 10_000) / 10_000;
}

export function gradeInfo(id: string) {
  return CREATOR_GRADES.find((g) => g.id === id) ?? CREATOR_GRADES[0];
}

/** 자동 승급 대상 등급 (공식 제외) 중 다음 등급 */
export function nextGrade(id: string) {
  const ladder = CREATOR_GRADES.filter((g) => g.id !== "official");
  const index = ladder.findIndex((g) => g.id === id);
  return index >= 0 && index < ladder.length - 1 ? ladder[index + 1] : null;
}


import { gradeInfo } from "@/lib/creator-rates";

/*
 * 마이페이지(app/(main)/me/page.tsx)의 '제작' 묶음에서 제작자 전용 줄을 누구에게 보일지 정한다. DB를 쓰지 않아 테스트에서 바로 부른다.
 */

export type CreatorSignals = {
  /** 지우지 않은 내 캐릭터 수 (비공개·링크 공개 포함) */
  characters: number;
  /** 임시 저장 수 */
  drafts: number;
  /** user.creator_grade */
  grade: string;
  /** 보유 플로린 */
  stars: number;
};

/**
 * 제작자 전용 줄(수익·정산, 받은 후원, 내 제작자 페이지)을 보일지. 캐릭터나 임시 저장이 있거나, 제작자 등급이 있거나, 플로린이 있으면 보인다.
 * 등급은 전체 공개작이 생겨야 오르고(lib/creator.ts computeGrade), 플로린은 친구 초대 팬 유입 보상으로 비제작자도 받으므로(lib/referrals.ts)
 * 셋을 함께 본다. 플로린을 받은 사람은 교환·정산 화면에 닿아야 한다.
 */
export function showsCreatorTools(s: CreatorSignals) {
  return s.characters > 0 || s.drafts > 0 || gradeInfo(s.grade).id !== "none" || s.stars > 0;
}

/** 후원 내역 링크: 제작자는 받은 후원(기본 탭), 그 밖에는 보낸 후원 탭으로 바로 연다 */
export function donationsHref(creator: boolean) {
  return creator ? "/me/donations" : "/me/donations?tab=sent";
}

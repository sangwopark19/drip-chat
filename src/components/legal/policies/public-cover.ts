import { ADULT_VIEW_EFFECTIVE_DATE, type Policy, type PolicyBlock } from "./types";

export const PUBLIC_COVER_DATE = "2026-12-22";
// 2027-01-12 성인 인증을 마치면 '성인작 보기'가 함께 켜지게 바뀌어, 회원이 직접 켠다는 표현을 "켜져 있어야"로 고쳤다(이용약관·청소년 보호 정책과 같은 날).
export const PUBLIC_COVER_RULE = "성인 작품도 전체 이용가 기준으로 별도 심사한 표지와 제목, 소개를 19 표시와 함께 인증 전 웹 홈과 상세에 보여 줄 수 있어요. 성인용 본문과 추가 이미지, 대화는 성인 인증을 마치고 ‘성인작 보기’가 켜져 있어야 이용할 수 있어요.";

const changes: Record<string, [string, string]> = {
  terms: ["성인 인증을 하지 않은 회원에게는", "성인 콘텐츠는 인증 전 목록·검색·추천에서 숨겨요. 웹 홈과 상세에는 다음 기준을 적용해요."],
  youth: ["모든 회원에게 기본으로 세이프티 필터가", "모든 회원에게 세이프티 필터를 기본 적용해요. 성인용 콘텐츠는 목록·검색·추천에서 숨기고, 공개 표지에는 다음 기준을 적용해요."],
  "character-creation": ["성적인 내용이나 강한 폭력 묘사가", "성적인 내용이나 강한 폭력 묘사가 중심인 캐릭터는 이용 대상을 ‘성인’으로 설정해 주세요. 성인 인증을 마친 제작자만 등록할 수 있어요. 공개용 표지와 제목, 소개를 변경하면 전체 이용가 공개 기준을 다시 확인해요."],
  community: ["성인 콘텐츠는 성인 인증을 마치고", "성인용 표현은 성인 인증을 마치고 성인작 보기가 켜져 있는 회원만 이용하는 작품 안에서만 허용돼요. 공개용 표지·제목·소개, 댓글과 게시글에는 노골적인 표현을 쓰지 마세요."],
};

/** 현행 약관과 외부 홍보 개정 예정본 모두에 같은 웹 운영 기준을 적용한다. 이전 원문은 비교용으로 보존한다. */
export function publicCoverPolicy(policy: Policy, previous: boolean) {
  const change = changes[policy.slug];
  if (!change || (previous && !(policy.slug === "terms" && policy.effectiveDate === ADULT_VIEW_EFFECTIVE_DATE))) return null;
  const [prefix, replacement] = change;
  let before = "";
  function amend(text: string) {
    if (!text.startsWith(prefix)) return text;
    before = text;
    return replacement + " " + PUBLIC_COVER_RULE;
  }
  const sections = policy.sections.map(s => ({
    ...s, blocks: s.blocks.map((b): PolicyBlock => typeof b === "string" ? amend(b) : Array.isArray(b) ? b.map(amend) : b),
  }));
  return before ? { sections, before } : null;
}

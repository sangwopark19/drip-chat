import type { Policy } from "../types";
import { characterCreation } from "./character-creation";
import { community } from "./community";
import { cookies } from "./cookies-2026-12-21";
import { creator } from "./creator-2026-12-07";
import { marketing } from "./marketing";
import { privacy } from "./privacy-2026-12-21";
import { terms } from "./terms-2027-01-12";
import { youth } from "./youth-2026-12-07";

/**
 * 지금 문서 바로 전에 적용된 문서. 이전 버전 기록으로 남긴다.
 * 이용약관은 2027-01-12 시행본, 제작자 운영 정책은 2026-12-07 시행본이다(둘 다 외부 홍보 개정 전). 그보다 앞선 보존본도 그대로 남겨 둔다.
 * 청소년 보호 정책은 '성인작 보기' 문장을 고치기 전인 2026-12-07 시행본이다(그 앞 보존본: youth.ts).
 * 개인정보처리방침과 쿠키 정책은 새해 운세 개정 전인 2026-12-21 시행본이다(그 앞 보존본: *-2026-12-11.ts, privacy.ts, cookies.ts).
 * 마케팅 정보 수신 동의도 새해 운세 개정 전 문서(2026-11-03 시행본)를 둔다.
 * 개정본을 공지 기간에 미리 올릴 때에는 시행일 전에 가입하거나 이용하는 회원이 지금 적용되는 내용을 볼 수 있어야 하므로,
 * 다음 개정 때도 고치기 전 문서를 여기에 둔다. 숫자는 운영 상수에서 읽으므로 상수를 바꾸면 여기에도 반영된다.
 */
export const PREVIOUS_POLICIES: Policy[] = [terms, privacy, cookies, community, characterCreation, creator, youth, marketing];

export const PREVIOUS_POLICY_SLUGS = PREVIOUS_POLICIES.map((p) => p.slug);

export function findPreviousPolicy(slug: string) {
  return PREVIOUS_POLICIES.find((p) => p.slug === slug);
}

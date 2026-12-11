import type { Policy } from "../types";
import { characterCreation } from "./character-creation";
import { community } from "./community";
import { cookies } from "./cookies";
import { creator } from "./creator";
import { privacy } from "./privacy";
import { terms } from "./terms";
import { youth } from "./youth";

/**
 * 지금 문서 바로 전에 적용된 문서. 이전 버전 기록으로 남긴다.
 * 이용약관·운영 정책들은 2026-12 전면 개정(2026-12-07 시행) 전 문서, 개인정보처리방침·쿠키 정책은 2026-12-11 방문 분석 기본 켜짐 개정 전 문서다.
 * 개정본을 공지 기간에 미리 올릴 때에는 시행일 전에 가입하거나 이용하는 회원이 지금 적용되는 내용을 볼 수 있어야 하므로,
 * 다음 개정 때도 고치기 전 문서를 여기에 둔다. 숫자는 운영 상수에서 읽으므로 상수를 바꾸면 여기에도 반영된다.
 */
export const PREVIOUS_POLICIES: Policy[] = [terms, privacy, cookies, community, characterCreation, creator, youth];

export const PREVIOUS_POLICY_SLUGS = PREVIOUS_POLICIES.map((p) => p.slug);

export function findPreviousPolicy(slug: string) {
  return PREVIOUS_POLICIES.find((p) => p.slug === slug);
}

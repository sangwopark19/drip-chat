import type { Policy } from "../types";
import { characterCreation } from "./character-creation";
import { community } from "./community";
import { creator } from "./creator";
import { privacy } from "./privacy";
import { terms } from "./terms";
import { youth } from "./youth";

/**
 * 2026-12 전면 개정 전까지 적용되는 개정 전 문서.
 * 개정본은 공지 기간에 미리 올리므로, 시행일 전에 가입하거나 이용하는 회원이 지금 적용되는 내용을 볼 수 있게 남긴다.
 * 시행일이 지난 뒤에도 이전 버전 기록으로 둔다. 숫자는 운영 상수에서 읽으므로 상수를 바꾸면 여기에도 반영된다.
 */
export const PREVIOUS_POLICIES: Policy[] = [terms, privacy, community, characterCreation, creator, youth];

export const PREVIOUS_POLICY_SLUGS = PREVIOUS_POLICIES.map((p) => p.slug);

export function findPreviousPolicy(slug: string) {
  return PREVIOUS_POLICIES.find((p) => p.slug === slug);
}

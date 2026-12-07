import { characterCreation } from "./character-creation";
import { community } from "./community";
import { cookies } from "./cookies";
import { creator } from "./creator";
import { marketing } from "./marketing";
import { privacy } from "./privacy";
import { terms } from "./terms";
import type { Policy } from "./types";
import { youth } from "./youth";

export { effectiveDateLabel, POLICY_EFFECTIVE_DATE } from "./types";
export { findPreviousPolicy, PREVIOUS_POLICY_SLUGS } from "./previous";
export type { Policy, PolicyBlock, PolicySection, PolicyTable } from "./types";

/** /policy/[slug] 순서 그대로 목록·푸터에 쓴다 */
export const POLICIES: Policy[] = [terms, privacy, cookies, community, characterCreation, creator, youth, marketing];

export const POLICY_SLUGS = POLICIES.map((p) => p.slug);

export function findPolicy(slug: string) {
  return POLICIES.find((p) => p.slug === slug);
}

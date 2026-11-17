import { characterCreation } from "./character-creation";
import { community } from "./community";
import { cookies } from "./cookies";
import { creator } from "./creator";
import { marketing } from "./marketing";
import { privacy } from "./privacy";
import { terms } from "./terms";
import type { Policy, PolicyBlock } from "./types";
import { youth } from "./youth";

export { effectiveDateLabel, POLICY_EFFECTIVE_DATE } from "./types";
export type { Policy, PolicyAdultHidden, PolicyBlock, PolicySection, PolicyTable } from "./types";

/** /policy/[slug] 순서 그대로 목록·푸터에 쓴다 */
export const POLICIES: Policy[] = [terms, privacy, cookies, community, characterCreation, creator, youth, marketing];

export const POLICY_SLUGS = POLICIES.map((p) => p.slug);

export function findPolicy(slug: string) {
  return POLICIES.find((p) => p.slug === slug);
}

/**
 * 보여 줄 문서. 사이트가 성인 콘텐츠를 숨기는 중(adultVisible false)이면 문서의 adultHidden 문구로 바꾼다.
 * 바꿀 글이 원문에 없으면 그대로 두므로, 원문을 고칠 때는 adultHidden도 함께 고친다(policies.test.ts가 확인한다).
 */
export function policyView(policy: Policy, adultVisible: boolean): Policy {
  if (adultVisible || !policy.adultHidden) return policy;
  const { sections: sectionMap = {}, text = {} } = policy.adultHidden;
  const swap = (value: string) => (Object.hasOwn(text, value) ? text[value] : value);
  const swapBlock = (block: PolicyBlock): PolicyBlock | null => {
    if (typeof block === "string") return swap(block);
    if (Array.isArray(block)) return block.map(swap).filter((item): item is string => item !== null);
    const rows = block.rows.map((row) => row.map(swap)).filter((row): row is string[] => row.every((cell) => cell !== null));
    return { head: block.head, rows };
  };
  const sections = policy.sections.flatMap((section) => {
    const replaced = Object.hasOwn(sectionMap, section.title) ? sectionMap[section.title] : section;
    if (!replaced) return [];
    return [{ title: replaced.title, blocks: replaced.blocks.map(swapBlock).filter((b): b is PolicyBlock => b !== null) }];
  });
  return { ...policy, sections };
}

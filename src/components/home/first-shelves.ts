type Shelf = {
  kind: string;
  ranked?: boolean;
  items: readonly { id: string }[];
};

/**
 * 모바일 일반 홈에서 신작 두 편과 겹치는 인기 미리보기만 건너뛴다.
 * 인기 순서를 바꾸지 않고 두 번째 새 작품까지 확인한 뒤 멈춘다.
 * 전체 랭킹, 번호가 붙은 목록, 광고와 회원 맞춤 추천은 그대로 둔다.
 */
export function mobilePopularOmissions(
  sections: readonly Shelf[],
  { signedIn, ad }: { signedIn: boolean; ad: boolean },
): ReadonlySet<string> | undefined {
  const [first, second] = sections;
  if (signedIn || ad || !first || !second || first.ranked || second.ranked) return;
  if (!["trending", "new", "rising", "boost"].includes(first.kind) || second.kind !== "popular") return;

  const featured = new Set(first.items.slice(0, 2).map(item => item.id));
  if (featured.size < 2) return;

  const omit = new Set<string>();
  const next = new Set<string>();
  for (const { id } of second.items) {
    if (featured.has(id)) omit.add(id);
    else next.add(id);
    if (next.size === 2) return omit.size ? omit : undefined;
  }
  // 대체할 두 편이 없으면 원래 표지를 모두 남긴다.
}

/**
 * 홈 상단 캐러셀 배너는 그림에 글자가 이미 들어 있으면 제목을 비워 둘 수 있다.
 * 그때는 사이트가 글자와 어두운 그라데이션을 얹지 않고 그림만 보여 준다.
 * 띠 배너는 그림 위에 제목을 꼭 보여 주므로 제목이 있어야 한다.
 */
export type BannerTextFields = {
  label: string;
  title: string;
  subtitle: string;
  tags: string[];
};

/** 이전 진입 팝업과 가입 보상 배너는 DB에 남아 있어도 홈에 노출하지 않는다. */
export function isRetiredBanner(banner: { type: string; imageUrl: string | null }): boolean {
  return banner.type === "popup" || banner.imageUrl === "/seed/banners/welcome.webp";
}

/** 그림 위에 얹을 글자가 하나라도 있는지 */
export function bannerHasText(b: BannerTextFields): boolean {
  return Boolean(
    b.label.trim() || b.title.trim() || b.subtitle.trim() || b.tags.length,
  );
}

/** 저장 전 제목 검사. 통과하면 null, 아니면 관리자에게 보여 줄 문구 */
export function bannerTitleIssue(v: {
  type: string;
  title: string;
  imageUrl: string | null;
}): string | null {
  if (v.title.trim()) return null;
  if (v.type !== "hero") return "제목을 입력하세요";
  if (!v.imageUrl) return "제목을 비우려면 글자가 든 그림을 올려 주세요";
  return null;
}

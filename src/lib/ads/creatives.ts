/** 실제로 등록한 소재만 집계·비용 입력과 외부 브라우저 전달에 쓴다. 키는 재사용하지 않는다. */
export const CREATIVES = {
  return_dialogue: { label: "유튜브 쇼츠", source: "youtube", campaign: "chae_xmas26_shorts", scene: "wish" },
  chae_reel_a: { label: "메타 릴스 A", source: "instagram", campaign: "areun_ig_dec26", scene: "box" },
  chae_reel_b: { label: "메타 릴스 B", source: "instagram", campaign: "areun_ig_dec26", scene: "box" },
  ugc_box_a: { label: "틱톡 선물상자 A", source: "tiktok", campaign: "xmas26_carousel", scene: "box" },
  ugc_box_b: { label: "틱톡 선물상자 B", source: "tiktok", campaign: "xmas26_carousel", scene: "box" },
} as const;
export type Creative = keyof typeof CREATIVES;
export const creativeKeys = Object.keys(CREATIVES) as Creative[];

export function creativeKey(source: unknown, campaign: unknown, content: unknown): Creative | null {
  if (typeof content !== "string" || !Object.hasOwn(CREATIVES, content)) return null;
  const key = content as Creative;
  const entry = CREATIVES[key];
  return source === entry.source && campaign === entry.campaign ? key : null;
}

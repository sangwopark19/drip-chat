/**
 * 내 작품 분류. 앞의 네 개(전체·공개·심사 중·임시 저장)는 360px 폭에서도 한 화면에 보인다.
 * 반려됨은 반려된 작품이 있을 때만 줄에 나온다. 주소(?tab=) 값은 알림·다른 화면이 쓰므로 이름을 바꾸지 않는다.
 */
export const MY_CHARACTER_TABS = [
  { value: "all", label: "전체" },
  { value: "public", label: "공개" },
  { value: "review", label: "심사 중" },
  { value: "draft", label: "임시 저장" },
  { value: "rejected", label: "반려됨" },
  { value: "private", label: "비공개" },
  { value: "link", label: "링크 공개" },
  { value: "character", label: "캐릭터챗" },
  { value: "game", label: "채팅 게임" },
] as const;

export const MY_CHARACTER_SORTS = [
  { value: "recent", label: "최신순" },
  { value: "chats", label: "대화순" },
] as const;

export type MyCharacterTab = (typeof MY_CHARACTER_TABS)[number]["value"];
export type MyCharacterSort = (typeof MY_CHARACTER_SORTS)[number]["value"];

export function parseTab(value: unknown): MyCharacterTab {
  return MY_CHARACTER_TABS.some((t) => t.value === value) ? (value as MyCharacterTab) : "all";
}

export function parseSort(value: unknown): MyCharacterSort {
  return MY_CHARACTER_SORTS.some((s) => s.value === value) ? (value as MyCharacterSort) : "recent";
}

export function myCharactersHref(tab: MyCharacterTab, sort: MyCharacterSort) {
  const params = new URLSearchParams();
  if (tab !== "all") params.set("tab", tab);
  if (sort !== "recent") params.set("sort", sort);
  const qs = params.toString();
  return qs ? `/my/characters?${qs}` : "/my/characters";
}

/** 작품 한 줄에 하나만 붙이는 상태 */
export type WorkStatus = "rejected" | "review" | "draft" | "public" | "private" | "link";

type StatusSource = { status: string; visibility: string; reviewStatus: string };

/**
 * 제작자가 지금 알아야 할 상태 하나. 심사를 통과하지 못했거나 심사 중인 작품은 공개 범위와 상관없이 독자에게 보이지 않으므로
 * (lib/queries/characters.ts의 characterAccess) 공개 범위보다 앞선다. 임시 저장은 심사 상태가 뜻이 없다.
 */
export function workStatus({ status, visibility, reviewStatus }: StatusSource): WorkStatus {
  if (status !== "published") return "draft";
  if (reviewStatus === "rejected") return "rejected";
  if (reviewStatus === "pending") return "review";
  return visibility === "public" || visibility === "link" ? visibility : "private";
}

/** 분류는 줄에 보이는 상태와 같은 기준으로 나눈다 */
export function matchesTab(work: StatusSource & { isGame: boolean }, tab: MyCharacterTab) {
  if (tab === "all") return true;
  if (tab === "game" || tab === "character") return work.isGame === (tab === "game");
  return workStatus(work) === tab;
}

/** 상태 이름과 글자색. 색은 뜻이 있는 것만 쓴다: 반려 위험, 대기 주의, 공개 성공 (밝은 벌의 -400 글자는 globals.css가 -800으로 바꾼다) */
export const WORK_STATUS: Record<WorkStatus, { label: string; tone: string }> = {
  rejected: { label: "반려됨", tone: "text-destructive" },
  review: { label: "심사 중", tone: "text-amber-400" },
  draft: { label: "임시 저장", tone: "text-amber-400" },
  public: { label: "공개", tone: "text-emerald-400" },
  private: { label: "비공개", tone: "text-muted-foreground" },
  link: { label: "링크 공개", tone: "text-muted-foreground" },
};

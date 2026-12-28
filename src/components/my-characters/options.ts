export const MY_CHARACTER_TABS = [
  { value: "all", label: "전체" },
  { value: "character", label: "캐릭터챗" },
  { value: "game", label: "채팅 게임" },
  { value: "public", label: "공개" },
  { value: "private", label: "비공개" },
  { value: "link", label: "링크 공개" },
  { value: "draft", label: "임시 저장" },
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

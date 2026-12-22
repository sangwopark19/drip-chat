export const STORE_TABS = ["charge", "pass", "rewards", "history"] as const;
export type StoreTab = (typeof STORE_TABS)[number];

export function parseStoreTab(value: string | undefined): StoreTab {
  return (STORE_TABS as readonly string[]).includes(value ?? "") ? (value as StoreTab) : "charge";
}

/** 상점 안에서 이동할 때 필요한 표식만 만든다. 원본 주소, 쿠폰이나 복귀할 방 번호는 복사하지 않는다. */
export function storeHref(tab: StoreTab, { fromRoom, view, filter }: {
  fromRoom?: boolean;
  view?: "points" | "orders" | "passes";
  filter?: "all" | "earn" | "use" | "expire";
} = {}) {
  const params = new URLSearchParams();
  if (tab !== "charge") params.set("tab", tab);
  if (tab === "history") {
    if (view && view !== "points") params.set("view", view);
    else if (filter && filter !== "all") params.set("f", filter);
  }
  if (fromRoom) params.set("from", "chat");
  return params.size ? `/store?${params}` : "/store";
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStoreTab, STORE_TABS, storeHref } from "./store-href";

test("방 연결은 상점 탭·내역 종류·필터에서 유지되고 일반 상점에는 붙지 않는다", () => {
  for (const tab of STORE_TABS) {
    const ordinary = tab === "charge" ? "/store" : "/store?tab=" + tab;
    assert.equal(storeHref(tab), ordinary);
    assert.equal(storeHref(tab, { fromRoom: true }), ordinary + (tab === "charge" ? "?" : "&") + "from=chat");
  }
  for (const view of ["points", "orders", "passes"] as const) {
    const base = "/store?tab=history" + (view === "points" ? "" : "&view=" + view);
    assert.equal(storeHref("history", { view }), base);
    assert.equal(storeHref("history", { view, fromRoom: true }), base + "&from=chat");
  }
  for (const filter of ["all", "earn", "use", "expire"] as const) {
    const base = "/store?tab=history" + (filter === "all" ? "" : "&f=" + filter);
    assert.equal(storeHref("history", { filter, fromRoom: true }), base + "&from=chat");
    assert.equal(storeHref("charge", { filter, fromRoom: true }), "/store?from=chat");
  }
  assert.equal(parseStoreTab("https://outside.invalid"), "charge");
});

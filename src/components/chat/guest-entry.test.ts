import assert from "node:assert/strict";
import { test } from "node:test";
import { AD_WORK, advertisedScene, openings, type GuestView } from "@/lib/guest/scenes";
import { CREATIVES } from "@/lib/ads/creatives";
import { guestEntry } from "./guest-entry";

test("쇼츠의 첫 답장만 짧게 제시하고 광고 대사와 다른 매체의 도입은 보존한다", () => {
  for (const [key, creative] of Object.entries(CREATIVES)) {
    const scene = advertisedScene(AD_WORK, { utm_source: creative.source, utm_campaign: creative.campaign,
      utm_medium: "paid_social", utm_content: key });
    assert.ok(scene);
    const entry = guestEntry(scene, null);
    if (creative.source === "youtube") {
      assert.equal(entry.variant, "short");
      assert.equal(entry.firstMessage, openings.wish.firstMessage);
      assert.ok(entry.situation.length < openings.wish.situation.length);
      assert.deepEqual(entry.replySuggestions, ["그럼, 네가 빌었어?", "아니, 반품할 건데?"]);
      assert.ok(entry.replySuggestions.every(text => text.trim() && text.length <= 12));
    } else {
      assert.deepEqual(entry, { ...openings.box, variant: "base" });
    }
  }
});

test("비어 있는 임시 방은 진입 소재를 따르고 답변이 생기면 다른 광고를 눌러도 원래 방을 표시한다", () => {
  const view: Pick<GuestView, "scene" | "turns"> = { scene: "box", turns: [] };
  assert.deepEqual(guestEntry("wish", view), guestEntry("wish", null));
  view.turns.push({ text: "첫 답장", answer: "첫 답변" });
  assert.deepEqual(guestEntry("wish", view), { ...openings.box, variant: "base" });
  const existing = { ...view, scene: "wish" as const };
  for (const scene of ["wish", "box"] as const) {
    assert.deepEqual(guestEntry(scene, existing), { ...openings.wish, variant: "base" });
  }
});

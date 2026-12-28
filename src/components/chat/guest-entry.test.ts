import assert from "node:assert/strict";
import { test } from "node:test";
import { AD_WORK, advertisedScene, openings, type GuestView } from "@/lib/guest/scenes";
import { CREATIVES } from "@/lib/ads/creatives";
import { guestEntry } from "./guest-entry";

test("광고 첫 화면은 영상 속 대사와 짧은 추천 두 가지를 함께 보여 준다", () => {
  for (const [key, creative] of Object.entries(CREATIVES)) {
    const scene = advertisedScene(AD_WORK, { utm_source: creative.source, utm_campaign: creative.campaign,
      utm_medium: "paid_social", utm_content: key });
    assert.ok(scene);
    const entry = guestEntry(scene, null);
    assert.equal(entry.variant, "short");
    assert.equal(entry.replySuggestions.length, 2);
    assert.ok(entry.replySuggestions.every(text => text.trim() && text.length <= 12));
    if (creative.source === "youtube") {
      assert.equal(entry.firstMessage, openings.wish.firstMessage);
      assert.ok(entry.situation.length < openings.wish.situation.length);
      assert.deepEqual(entry.replySuggestions, ["그럼, 네가 빌었어?", "아니, 반품할 건데?"]);
    } else {
      assert.equal(entry.firstMessage, openings.box.firstMessage);
      assert.ok(entry.situation.length < openings.box.situation.length);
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

test("같은 쇼츠 광고의 릴스 A만 선물 상자 장면으로 열고 기존 대화는 바꾸지 않는다", () => {
  const link = { utm_medium: "paid_social", utm_source: "youtube", utm_campaign: "chae_xmas26_shorts", utm_content: "return_dialogue" };
  assert.equal(advertisedScene(AD_WORK, link), "wish");
  assert.equal(advertisedScene(AD_WORK, { ...link, utm_term: "meta_reel_a" }), "box");
  assert.equal(advertisedScene(AD_WORK, { ...link, utm_term: "other" }), "wish");
  assert.equal(advertisedScene(AD_WORK, { ...link, utm_term: ["meta_reel_a", "other"] }), null);
  assert.equal(advertisedScene(AD_WORK, { ...link, utm_term: "meta_reel_a", utm_campaign: "other" }), null);
});

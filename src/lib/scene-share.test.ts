import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEntryPath, browserEntryUrl } from "@/components/auth/auth-entry";
import { sanitizeSearch } from "@/lib/analytics/shared";
import { isAdShareableUrl } from "@/lib/ads/shared";
import { AD_WORK, advertisedScene } from "@/lib/guest/scenes";
import { cleanSignupRef } from "@/lib/signup-ref";
import { cardQuestion, sceneLink } from "./scene-share";
import { isPublicWork, PUBLIC_ORIGIN, publicTitle, suppliedGenres } from "./public-work";

const scene = { id: "public-start", key: "001122aabb", title: "첫 만남", preview: "공개된 시작 장면" };
const own = { id: AD_WORK, name: "공개작", key: "f00cc1bb2e" };
const cross = { ...own, id: "24179665-8cb5-4cd0-861f-9bfa4642b3ed" };

test("공식·제작자·교차 추천·독자 링크는 서로 다른 공개 코드이고 광고 체험·자동 초대 등록에 쓰지 않는다", () => {
  for (const [maker, official, card, kind, medium] of [
    [own, false, false, "own", "creator"], [cross, false, true, "cross", "creator"],
    [null, true, true, "home", "owned"], [null, false, true, "card", "share"], [null, false, false, "link", "share"],
  ] as const) {
    const path = sceneLink(AD_WORK, scene, maker, official, card, "public-alt", false);
    const url = new URL(path, PUBLIC_ORIGIN);
    const q = Object.fromEntries(url.searchParams);
    assert.equal(url.pathname, "/character/" + AD_WORK);
    assert.equal(q.scene, scene.id);
    assert.equal(q.alt, card ? "public-alt" : undefined);
    assert.equal(q.utm_medium, medium);
    assert.equal(q.utm_content, kind + "-" + scene.key);
    assert.equal(cleanSignupRef(q.ref), "w-" + scene.key + "-" + kind);
    assert.equal(advertisedScene(AD_WORK, q), null);
    assert.equal(sanitizeSearch(url.search), "");
    assert.equal(isAdShareableUrl(url.pathname, url.search), false);
    for (const value of [scene.title, scene.preview, "inviteWork", "referral", "ticket", "orderId"]) assert(!path.includes(value));
    const entry = browserEntryUrl("/signup", PUBLIC_ORIGIN, "google", { ...q, gclid: "omitted" });
    assert.equal(entry.searchParams.get("ref"), q.ref);
    assert.equal(entry.searchParams.get("utm_content"), q.utm_content);
    assert(!entry.href.includes("omitted"));
  }
});

test("친구 초대는 선택한 공개 작품만 전달하고, 브라우저를 바꿀 때 원래 티켓·해시·개인 쿼리를 버린다", () => {
  const path = sceneLink(AD_WORK, scene, cross, false, true, undefined, true);
  assert.equal(new URL(path, PUBLIC_ORIGIN).searchParams.get("inviteWork"), cross.id);
  const entry = browserEntryPath("signup", "/chat/start?ticket=secret#private", AD_WORK, 1, { key: scene.key, inviteWork: cross.id });
  assert(!/secret|private|ticket/.test(entry));
  const q = new URL(entry, PUBLIC_ORIGIN).searchParams;
  assert.equal(q.get("start"), scene.key);
  assert.equal(q.get("inviteWork"), cross.id);
  const bad = browserEntryPath("login", "/chat/start?ticket=x", AD_WORK, 1, { key: "user@invalid", inviteWork: "https://invalid.test" });
  assert(!/inviteWork|invalid|start=/.test(bad));
  assert.equal(browserEntryPath("login", "/chat/start?ticket=x", undefined, 1, { key: scene.key, inviteWork: cross.id }), "/login");
  assert.equal(cardQuestion(scene).options.length, 2);
  assert.deepEqual(cardQuestion(scene, { ...scene, title: "다른 시작" }).options, ["첫 만남", "다른 시작"]);
});

test("일반 공개 승인작만 검색·공유 대상으로 쓰고 실제로 공급되는 장르만 연결한다", () => {
  const work = { status: "published", visibility: "public", moderation: "ok", reviewStatus: "approved", isAdult: false };
  assert(isPublicWork(work));
  for (const change of [{ visibility: "link" }, { visibility: "private" }, { moderation: "violated" }, { moderation: "hidden" },
    { status: "draft" }, { status: "deleted" }, { reviewStatus: "pending" }, { reviewStatus: "rejected" }, { isAdult: true }]) {
    assert.equal(isPublicWork({ ...work, ...change }), false);
  }
  assert.deepEqual(suppliedGenres([]), []);
  assert.deepEqual(suppliedGenres([{ pairing: "both", isExclusive: true, romance: false }]), ["bl", "hl", "drip-only"]);
  assert.deepEqual(suppliedGenres([{ pairing: "none", isExclusive: false, romance: true }]), ["romance"]);
  assert.equal(publicTitle({ name: "작품명", pairing: "none", tags: ["재회", "겨울"] }), "작품명 · 재회 · 겨울 · AI 캐릭터 대화");
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { safeNext } from "@/components/auth/safe-next";
import { adultDestination, adultEntryHref } from "./adult-entry";
import { coverColors, lockedCover } from "./locked-cover";

test("19 메뉴와 상세에서 로그인 후에도 같은 작품 또는 목록으로 돌아온다", () => {
  for (const target of ["/adult", "/character/" + randomUUID()]) {
    const login = new URL(adultEntryHref(target, true), "https://areun.ai");
    const settings = new URL(safeNext(login.searchParams.get("next")), login.origin);
    assert.equal(login.pathname, "/login");
    assert.equal(settings.pathname, "/settings/safety");
    assert.equal(settings.pathname + settings.search, adultEntryHref(target, false));
    assert.equal(adultDestination(settings.searchParams.get("next")), target);
  }
  for (const other of [null, "/", "//example.com", "/settings/safety", "/adult?next=//example.com",
    "/character/new", "/character/" + randomUUID() + "/edit", "/api/identity", "/login"]) {
    assert.equal(adultDestination(other), null);
  }
});

test("흐린 표지에는 색상 여섯 개만 남고 파일 정보나 글이 따라오지 않는다", async () => {
  const image = await sharp({ create: { width: 250, height: 360, channels: 4, background: "#ace" } })
    .withExif({ IFD0: { ImageDescription: "private" } }).png().toBuffer();
  assert.deepEqual(await coverColors(image), Array(6).fill("#aaccee"));
  assert.equal(await coverColors(Buffer.from("<svg/>")), null);
  assert.equal(await coverColors(new Uint8Array(8 * 1024 * 1024 + 1)), null);
});

test("심사 대기·차단·비공개·링크·숨긴 이미지와 외부 주소는 표지 색상에도 쓰지 않는다", async t => {
  const storage = await import("./storage");
  const driver = storage.storage();
  const local = driver.url("u/maker/one.webp");
  const work = { status: "published", reviewStatus: "approved", moderation: "ok", visibility: "public",
    isAdult: true, creatorId: "maker", cast: [], images: [], coverImage: local };
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#abc" } }).webp({ lossless: true }).toBuffer();
  const get = t.mock.method(driver, "get", async () => ({ bytes, contentType: "image/webp" }));
  for (const patch of [
    { status: "deleted" }, { reviewStatus: "pending" }, { visibility: "link" }, { visibility: "private" },
    { moderation: "hidden" }, { moderation: "violated" }, { isAdult: false }, { coverImage: "https://example.com/one.webp" },
    { coverImage: driver.url("u/other/one.webp") }, { images: [{ id: "one", url: local, emotion: "test", hidden: true }] },
  ]) assert.equal(await lockedCover({ ...work, ...patch }), null);
  assert.equal(get.mock.callCount(), 0);
  assert.deepEqual(await lockedCover(work), Array(6).fill("#aabbcc"));
  assert.equal(await lockedCover({ ...work, moderation: "hidden" }), null);
  assert.equal(get.mock.callCount(), 1);
});

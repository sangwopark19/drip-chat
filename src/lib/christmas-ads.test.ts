import assert from "node:assert/strict";
import test from "node:test";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { adHomeRecoveryPath } from "./ad-home";
import nextConfig from "../../next.config";

const gift = "https://areun.ai/events/christmas-gift";
const request = (url: string) => unstable_getResponseFromNextConfig({ url, nextConfig });

test("크리스마스 광고 두 건은 추적값을 유지해 홈으로 한 번만 이동한다", async () => {
  for (const query of [
    "utm_source=x&utm_medium=paid_social&utm_campaign=xmas26_card&twclid=example",
    "utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel&utm_id=123&ttclid=example",
  ]) {
    assert.equal(adHomeRecoveryPath("/events/christmas-gift", "?" + query), "/?" + query);
    assert.equal(adHomeRecoveryPath("/", "?" + query), undefined);
    assert.equal(adHomeRecoveryPath("/events/christmas", "?" + query), undefined);
    assert.equal(adHomeRecoveryPath("/events/christmas-gift", "?" + query + "&utm_source=x"), undefined);
    const response = await request(`${gift}?${query}`);
    assert.equal(response.status, 307);
    const home = new URL(response.headers.get("location")!, gift);
    assert.equal(home.href, `https://areun.ai/?${query}`);
    assert.equal((await request(home.href)).status, 200);
  }
});

test("홈 배너, 일반 공유와 다른 캠페인은 해당 이벤트 상세에 머문다", async () => {
  for (const url of [
    gift,
    "https://areun.ai/events/christmas",
    `${gift}?utm_source=x&utm_medium=organic&utm_campaign=xmas26_card`,
    `${gift}?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_card`,
    `${gift}?utm_source=x&utm_medium=paid_social&utm_campaign=other`,
  ]) {
    assert.equal((await request(url)).status, 200);
  }
});

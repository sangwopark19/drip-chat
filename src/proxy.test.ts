import assert from "node:assert/strict";
import { test } from "node:test";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { config, proxy } from "@/proxy";

const MOBILE_HOSTS = ["m.areun.ai", "127.0.0.1:3817"];
const WEB_HOSTS = ["areun.ai", "www.areun.ai", "drip-chat.vercel.app", "localhost:3000"];
const MOBILE_PATHS = ["/m", "/m/", "/m/view.js", "/m//view.js", "/api/mobile", "/api/mobile/v1/me", "/api/store/apple/v2", "/api/store/play/rtdn"];
const WEB_PATHS = [
  "/", "/tags?selected=a,b", "/ranking", "/me", "/my/characters", "/policy/terms", "/api/collect", "/api/chat",
  "/api/auth/get-session", "/api/payments/toss/return", "/_next/static/chunks/a.js", "/icons/app-192.png", "/api/mobiles", "/mm",
];

const matches = (host: string, path: string) =>
  unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: `https://${host}${path}`, headers: { host } });
const passes = (host: string, path: string) =>
  proxy(new NextRequest(`https://${host}${path}`, { headers: { host } })).headers.get("x-middleware-next") === "1";

test("모바일 호스트의 모든 주소와 웹 호스트의 모바일 경로에서는 proxy가 실행된다", () => {
  for (const host of MOBILE_HOSTS)
    for (const path of [...MOBILE_PATHS, ...WEB_PATHS, "//tags", "/m/%2e%2e/tags"]) assert.ok(matches(host, path), host + path);
  for (const host of WEB_HOSTS)
    for (const path of MOBILE_PATHS) {
      assert.ok(matches(host, path), host + path);
      assert.equal(passes(host, path), false, host + path);
    }
});

test("웹 화면 요청은 proxy를 거치지 않고, 빠진 요청은 원래 그대로 통과하던 것뿐이다", () => {
  for (const host of WEB_HOSTS)
    for (const path of WEB_PATHS) {
      assert.equal(matches(host, path), false, host + path);
      assert.ok(passes(host, path), host + path);
    }
});

import assert from "node:assert/strict";
import test from "node:test";
import { readStoreReturn, saveStoreReturn } from "./store-return";

function saved(href: string) {
  let value: string | null = null;
  saveStoreReturn(href, { setItem: (_key, next) => { value = next; } }, 0);
  return value;
}

test("충전하러 온 AI 이미지·후원 화면으로만, 정해진 시간 안에 돌아간다", () => {
  const image = saved("/ai-image?from=character-asset&characterId=a1");
  assert.deepEqual(readStoreReturn(image, 1), { href: "/ai-image?from=character-asset&characterId=a1", label: "그림 그리러 가기" });
  assert.deepEqual(readStoreReturn(saved("/creator/u_1"), 1), { href: "/creator/u_1", label: "후원하러 가기" });
  assert.equal(readStoreReturn(image, 46 * 60_000), null);
  for (const href of ["/", "/admin", "//evil.example", "https://evil.example/ai-image", "/ai-image/../admin", "/ai-image#x"]) assert.equal(saved(href), null, href);
  assert.equal(readStoreReturn(JSON.stringify({ href: "//evil.example", expires: 10 }), 1), null);
  assert.equal(readStoreReturn("깨진 값", 1), null);
});

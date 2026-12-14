import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isAiImageUrl } from "@/lib/ai-image-label";

/*
 * 화면의 'AI 생성' 표시는 AI 이미지 폴더(gen/<사용자>/)에 저장된 주소에만 붙인다.
 * 실행: pnpm test
 */

describe("AI 이미지 주소 판별", () => {
  test("저장소 종류와 상관없이 gen/<사용자>/<파일> 주소면 AI 이미지다", () => {
    assert.equal(isAiImageUrl("/files/gen/u_abc/1b2c-0-x9.webp"), true);
    assert.equal(isAiImageUrl("https://xyz.supabase.co/storage/v1/object/public/uploads/gen/u_abc/1b2c-0-x9.webp"), true);
    assert.equal(isAiImageUrl("https://cdn.example.com/gen/u_abc/1b2c-0-x9.webp?v=2"), true);
  });

  test("기기에서 올린 이미지·시드 이미지·폴더 주소는 아니다", () => {
    assert.equal(isAiImageUrl("/files/u/u_abc/cover.webp"), false);
    assert.equal(isAiImageUrl("/seed/characters/dojaeyun/cover.webp"), false);
    assert.equal(isAiImageUrl("/files/gen/u_abc/"), false);
    assert.equal(isAiImageUrl("https://cdn.example.com/u/u_abc/gen.webp"), false);
  });
});

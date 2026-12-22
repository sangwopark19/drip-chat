import assert from "node:assert/strict";
import test from "node:test";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { adultTagModelId, adultUtilityModelId, utilityModel, utilityModelId } from "./provider";
import { editImage } from "./venice-media";

test("장면 참조 편집은 Grok Imagine Edit에 1K로 보내고 정가와 대체 모델은 유지한다", async (t) => {
  const key = process.env.VENICE_API_KEY;
  t.after(() => {
    if (key === undefined) delete process.env.VENICE_API_KEY;
    else process.env.VENICE_API_KEY = key;
  });
  process.env.VENICE_API_KEY = "test";
  const send = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname.endsWith("/image/edit"), true);
    assert.deepEqual(JSON.parse(String(init.body)), {
      model: "grok-imagine-edit",
      prompt: "파란 하늘",
      image: "AQID",
      aspect_ratio: "3:4",
      resolution: "1K",
      output_format: "webp",
      safe_mode: true,
    });
    return new Response("edited", { headers: { "content-type": "image/webp" } });
  });
  const image = await editImage({
    model: SETTING_DEFAULTS.chatImageEditModel,
    prompt: "파란 하늘",
    image: Uint8Array.of(1, 2, 3),
    aspectRatio: "3:4",
    safeMode: true,
  });
  assert.equal(send.mock.callCount(), 1);
  assert.equal(image.contentType, "image/webp");
  assert.equal(SETTING_DEFAULTS.chatImageEditFallback, "");
  assert.equal(SETTING_DEFAULTS.chatImageEditCost, 230);
});

test("태그 전용 모델은 DeepSeek V4.1 Flash Uncensored를 쓰고 운영 설정을 우선한다", (t) => {
  const tag = process.env.VENICE_ADULT_TAG_MODEL;
  const other = [utilityModelId(), adultUtilityModelId()];
  t.after(() => {
    if (tag === undefined) delete process.env.VENICE_ADULT_TAG_MODEL;
    else process.env.VENICE_ADULT_TAG_MODEL = tag;
  });
  delete process.env.VENICE_ADULT_TAG_MODEL;
  const { model } = utilityModel(adultTagModelId());
  assert(typeof model !== "string");
  assert.equal(model.modelId, "deepseek-v4-1-flash-uncensored");
  process.env.VENICE_ADULT_TAG_MODEL = "custom-tag-model";
  assert.equal(adultTagModelId(), "custom-tag-model");
  assert.deepEqual([utilityModelId(), adultUtilityModelId()], other);
});

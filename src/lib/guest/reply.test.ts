import assert from "node:assert/strict";
import test from "node:test";
import { utilityModelId } from "@/lib/ai/provider";
import { guestReplyModel } from "./reply";

test("공통 동의 전후 비회원 체험은 같은 웹 보조 모델을 쓴다", () => {
  const model = utilityModelId();
  assert.equal(guestReplyModel(undefined), model);
  assert.equal(guestReplyModel({ "mobile-chat": "다른 모델", [model]: "허용 업체" }), model);
});

test("공통 동의 설정이 잘못됐거나 보조 모델이 누락된 경우 전송을 막는다", () => {
  assert.throws(() => guestReplyModel(null), /consent/);
  assert.throws(() => guestReplyModel({ "mobile-chat": "다른 모델" }), /consent/);
  assert.throws(() => guestReplyModel(Object.create({ [utilityModelId()]: "상속" })), /consent/);
});

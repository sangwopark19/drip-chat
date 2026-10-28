import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildGeneratePrompt, type GenerateDraft, type GenerateKind } from "@/lib/ai/character-generate";

const KINDS: GenerateKind[] = ["description", "systemPrompt", "scenario", "details"];

const draft = (over: Partial<GenerateDraft> = {}): GenerateDraft => ({
  name: "한서린",
  description: "",
  systemPrompt: "{{char}}는 28세 여성이다. 대기업 법무팀 변호사.",
  details: {},
  tags: [],
  pairing: "",
  isAdult: false,
  scenarios: [],
  ...over,
});

const pairingLine = (prompt: string) => prompt.split("\n").find((line) => line.startsWith("- 관계 장르:")) ?? "";

describe("캐릭터 자동 생성 프롬프트의 성별", () => {
  it("모든 생성 종류에서 제작자가 정한 성별을 따르고, 남성 캐릭터를 전제하지 않는다", () => {
    for (const kind of KINDS) {
      const { system } = buildGeneratePrompt({ kind, draft: draft() }, false);
      assert.match(system, /\{\{char\}\}의 성별은 제작자가 적은 성별·소개·캐릭터 설정을 그대로 따른다/, kind);
      assert.match(system, /관계 장르나 서비스 성향과 어긋나 보여도 성별을 바꾸거나 작성을 거절하지 않는다/, kind);
      assert.ok(!system.includes("남성 캐릭터"), kind);
    }
  });

  it("BL·HL의 성별은 정보에 성별이 적혀 있지 않을 때만 쓰는 기본값이다", () => {
    const bl = pairingLine(buildGeneratePrompt({ kind: "details", draft: draft({ pairing: "bl" }) }, false).prompt);
    assert.match(bl, /^- 관계 장르: BL\(남남 커플링\)\. \{\{char\}\}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 \{\{char\}\}와 \{\{user\}\} 모두 남성이다\./);
    const hl = pairingLine(buildGeneratePrompt({ kind: "details", draft: draft({ pairing: "hl" }) }, false).prompt);
    assert.match(hl, /^- 관계 장르: HL\(남녀 커플링\)\. \{\{char\}\}와 \{\{user\}\}는 서로 다른 성별이다\. \{\{char\}\}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면/);
    assert.equal(pairingLine(buildGeneratePrompt({ kind: "details", draft: draft() }, false).prompt), "- 관계 장르: 아직 정하지 않음");
  });

  it("상세 정보의 성별 칸은 소개·설정에 드러난 성별로 채운다", () => {
    const { prompt } = buildGeneratePrompt({ kind: "details", draft: draft({ pairing: "bl" }) }, false);
    assert.match(prompt, /성별\(gender\)은 소개·캐릭터 설정에 드러난 \{\{char\}\}의 성별을 그대로 쓴다/);
  });

  it("캐릭터 설정을 다듬을 때 설정이 정한 성별을 바꾸지 않는다", () => {
    const { prompt } = buildGeneratePrompt({ kind: "systemPrompt", draft: draft({ pairing: "bl" }) }, false);
    assert.match(prompt, /설정이 정한 \{\{char\}\}의 성별·나이·직업 같은 기본 사실은 바꾸지 않는다/);
  });

  it("제작자가 적은 성별 칸은 캐릭터 정보에 그대로 들어간다", () => {
    const { prompt } = buildGeneratePrompt({ kind: "scenario", draft: draft({ pairing: "bl", details: { gender: "여성" } }) }, false);
    assert.ok(prompt.includes("\n- 성별: 여성\n"));
  });
});

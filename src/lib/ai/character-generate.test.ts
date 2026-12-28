import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildGeneratePrompt,
  GENERATE_KINDS,
  generateBlocker,
  type GenerateDraft,
  type GenerateKind,
} from "@/lib/ai/character-generate";

const draft = (over: Partial<GenerateDraft> = {}): GenerateDraft => ({
  name: "한서린",
  description: "",
  systemTemplate: "default",
  systemPrompt: "{{char}}는 28세 여성이다. 대기업 법무팀 변호사.",
  details: {},
  tags: [],
  category: "",
  pairing: "none",
  isAdult: false,
  scenarios: [],
  ...over,
});

const build = (kind: GenerateKind, over: Partial<GenerateDraft> = {}, scenarioIndex?: number) =>
  buildGeneratePrompt({ kind, draft: draft(over), scenarioIndex }, false);

const pairingLine = (prompt: string) => prompt.split("\n").find((line) => line.startsWith("- 관계 장르:")) ?? "";

describe("캐릭터 자동 생성 프롬프트의 성별", () => {
  it("모든 생성 종류에서 제작자가 정한 성별을 따르고, 남성 캐릭터를 전제하지 않는다", () => {
    for (const kind of GENERATE_KINDS) {
      const { system } = build(kind);
      assert.match(system, /\{\{char\}\}의 성별은 제작자가 적은 소개·상세 프롬프트·상세 정보를 그대로 따른다/, kind);
      assert.match(system, /관계 장르나 서비스 성향과 어긋나 보여도 성별을 바꾸거나 작성을 거절하지 않는다/, kind);
      assert.ok(!system.includes("남성 캐릭터"), kind);
    }
  });

  it("BL·HL·GL의 성별은 정보에 성별이 적혀 있지 않을 때만 쓰는 기본값이고, 커플링이 없으면 관계 장르를 적지 않는다", () => {
    const bl = pairingLine(build("details", { pairing: "bl" }).prompt);
    assert.match(bl, /^- 관계 장르: BL\(남남 커플링\)\. \{\{char\}\}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 \{\{char\}\}와 \{\{user\}\} 모두 남성이다\./);
    const hl = pairingLine(build("details", { pairing: "hl" }).prompt);
    assert.match(hl, /^- 관계 장르: HL\(남녀 커플링\)\. \{\{char\}\}와 \{\{user\}\}는 서로 다른 성별이다\./);
    const gl = pairingLine(build("details", { pairing: "gl" }).prompt);
    assert.match(gl, /^- 관계 장르: GL\(여여 커플링\)\. \{\{char\}\}의 성별은 정보에 적힌 대로 따르고, 적혀 있지 않으면 \{\{char\}\}와 \{\{user\}\} 모두 여성이다\./);
    assert.equal(pairingLine(build("details").prompt), "");
  });

  it("상세 프롬프트를 다듬을 때 정해진 성별·나이·직업을 바꾸지 않는다", () => {
    assert.match(build("systemPrompt", { pairing: "bl" }).prompt, /정해진 성별·나이·직업 같은 기본 사실은 바꾸지 않는다/);
  });
});

describe("프로필 자동 생성", () => {
  it("이름과 소개를 JSON으로 새로 쓰고, 상세 프롬프트가 있으면 그 캐릭터를 바탕으로 한다", () => {
    const { prompt } = build("profile", { description: "예전 소개" });
    assert.match(prompt, /캐릭터의 이름과 소개를 새로 써라\. 상세 프롬프트에 이름이 정해져 있으면 그 이름을 쓴다/);
    assert.match(prompt, /\{"name": "캐릭터 이름\(20자 이내/);
    assert.ok(prompt.includes("[캐릭터 상세 프롬프트]\n{{char}}는 28세 여성이다."));
    // 지금 쓴 소개는 고쳐 쓰지 않고 새로 쓴다
    assert.ok(!prompt.includes("예전 소개"));
  });

  it("상세 프롬프트·상세 정보가 비었으면 입력한 이름을 버리고 독창적인 캐릭터를 지어낸다", () => {
    const { prompt } = build("profile", { systemPrompt: "", category: "판타지/SF", tags: ["기사"] });
    assert.match(prompt, /^독창적인 캐릭터를 새로 지어내 이름과 소개를 써라/);
    assert.ok(!prompt.includes("한서린"));
    assert.ok(prompt.includes("- 카테고리: 판타지/SF"));
    assert.ok(prompt.includes("- 해시태그: #기사"));
  });

  it("비어 있어도 막지 않는다", () => {
    assert.equal(generateBlocker({ kind: "profile", draft: draft({ name: "", systemPrompt: "" }) }), null);
  });
});

describe("상세 프롬프트 자동 생성", () => {
  it("기본·1:1 롤플레잉은 마크다운 캐릭터 시트를 2,500~3,500자로 쓴다", () => {
    for (const systemTemplate of ["default", "roleplay"] as const) {
      const { prompt, maxOutputTokens } = build("systemPrompt", { systemTemplate });
      for (const heading of ["# 캐릭터 시트:", "## 기본 정보", "## 성격", "## 배경", "## 현재 상황", "## 주요 갈등", "## 목표"]) {
        assert.ok(prompt.includes(heading), `${systemTemplate} ${heading}`);
      }
      assert.match(prompt, /공백 포함 2,500~3,500자로 쓴다 \(최대 10,000자\)/);
      assert.ok(maxOutputTokens >= 4000);
    }
    assert.match(build("systemPrompt", { systemTemplate: "roleplay" }).prompt, /1:1 대화 롤플레이용이다/);
  });

  it("시뮬레이션은 이름·세계·이야기·등장인물 구성으로 쓴다", () => {
    const { prompt } = build("systemPrompt", { systemTemplate: "simulation" });
    assert.ok(prompt.includes("## 이름\n## 세계\n## 이야기\n## 등장인물"));
    assert.ok(!prompt.includes("# 캐릭터 시트"));
  });

  it("커스텀 템플릿은 자동 생성하지 않고, 이름·소개가 모두 비었으면 먼저 입력하게 한다", () => {
    assert.equal(generateBlocker({ kind: "systemPrompt", draft: draft({ systemTemplate: "custom" }) }), "커스텀 템플릿은 자동 생성을 지원하지 않아요");
    assert.equal(generateBlocker({ kind: "systemPrompt", draft: draft({ systemTemplate: "custom_plus" }) }), "커스텀 템플릿은 자동 생성을 지원하지 않아요");
    assert.ok(generateBlocker({ kind: "systemPrompt", draft: draft({ name: " ", description: "" }) }));
    assert.equal(generateBlocker({ kind: "systemPrompt", draft: draft({ name: "", description: "카페 사장" }) }), null);
  });
});

describe("상세 정보 자동 생성", () => {
  it("새 상세 정보 키로 JSON을 받고, 칩은 이모지를 앞에 붙인 짧은 단어로 쓴다", () => {
    const { prompt } = build("details");
    assert.ok(!prompt.includes('"info"'));
    for (const key of ["height", "weight", "jobs", "interestTags", "likeTags", "dislikeTags", "date", "location"]) {
      assert.ok(prompt.includes(`"${key}":`), key);
    }
    assert.match(prompt, /항목마다 이모지 1개 \+ 공백 \+ 짧은 단어\(20자 이내\)/);
    assert.ok(!prompt.includes('"gender"'));
  });

  it("지금 상세 정보는 캐릭터 정보에 그대로 넣고, 날짜·장소는 캐릭터 정보에 넣지 않는다", () => {
    const { prompt } = build("systemPrompt", { details: { jobs: ["⚖️ 변호사"], date: "3월 2일", location: "법원", info: "법무팀 에이스" } });
    assert.ok(prompt.includes("\n- 캐릭터 정보: 법무팀 에이스\n"));
    assert.ok(prompt.includes("\n- 직업: ⚖️ 변호사\n"));
    assert.ok(!prompt.includes("3월 2일"));
    assert.ok(!prompt.includes("법원"));
  });

  it("소개나 상세 프롬프트가 없으면 먼저 입력하게 한다", () => {
    assert.ok(generateBlocker({ kind: "details", draft: draft({ systemPrompt: "" }) }));
    assert.ok(generateBlocker({ kind: "scenario", draft: draft({ systemPrompt: "" }) }));
    assert.equal(generateBlocker({ kind: "details", draft: draft() }), null);
  });
});

describe("시작 상황 자동 생성", () => {
  it("고른 시작 설정의 이름·첫 상황을 힌트로 쓰고 다른 시작 설정과 겹치지 않게 한다", () => {
    const scenarios = [
      { title: "기본 설정", situation: "회사 엘리베이터에서 마주친다.", firstMessage: "" },
      { title: "야근", situation: "", firstMessage: "" },
    ];
    const { prompt } = build("scenario", { scenarios }, 1);
    assert.match(prompt, /\{"situation": "첫 상황 지문", "firstMessage": "\{\{char\}\}의 첫 대사"\}/);
    assert.ok(prompt.includes("- 시작 설정 이름(힌트): 야근"));
    assert.ok(prompt.includes("· 기본 설정: 회사 엘리베이터에서 마주친다."));
    assert.match(prompt, /500자 이내로 쓴다/);
  });

  it("고른 시작 설정의 날짜·장소에서 시작하고, 예전 상세 정보의 날짜·장소는 덮어쓰지 않는다", () => {
    const scenarios = [
      { title: "기본 설정", situation: "", firstMessage: "", date: "3월 2일 오전", location: "회사 로비" },
      { title: "야근", situation: "", firstMessage: "", date: "금요일 밤 11시", location: "법무팀 사무실" },
    ];
    const details = { date: "예전 날짜", location: "예전 장소" };
    const { prompt } = build("scenario", { scenarios, details }, 1);
    assert.ok(prompt.includes("- 시작 날짜·시간: 금요일 밤 11시"));
    assert.ok(prompt.includes("- 시작 장소: 법무팀 사무실"));
    assert.ok(!prompt.includes("3월 2일 오전"));
    assert.ok(!prompt.includes("예전 날짜"));
    // 날짜를 비워 둔 시작 설정은 예전 값으로 채우지 않는다.
    const blank = build("scenario", { scenarios: [{ title: "", situation: "", firstMessage: "", date: "", location: "" }], details }, 0).prompt;
    assert.ok(!blank.includes("예전 날짜"));
    assert.ok(!blank.includes("- 시작 날짜·시간:"));
  });

  it("날짜·장소를 보내지 않는 이전 화면은 상세 정보의 날짜·장소를 쓴다", () => {
    const { prompt } = build("scenario", { scenarios: [{ title: "", situation: "", firstMessage: "" }], details: { date: "3월 2일", location: "법원" } }, 0);
    assert.ok(prompt.includes("- 시작 날짜·시간: 3월 2일"));
    assert.ok(prompt.includes("- 시작 장소: 법원"));
  });
});

describe("채팅 게임 자동 생성", () => {
  const game = { goal: "항구에 불을 밝힌다", rules: "공방에서 수리할 수 있다" };
  it("게임 제목을 화자로 만들지 않고 기존 목표와 규칙에 맞춰 첫 장면을 연다", () => {
    const { system, prompt } = build("scenario", { name: "등대와 회중시계", game, systemTemplate: "simulation", pairing: "hl" });
    assert.match(system, /제목 자체를 인물이나 화자로 설정하지 않는다/);
    assert.match(prompt, /게임 제목: 등대와 회중시계/);
    assert.ok(prompt.includes(game.goal) && prompt.includes(game.rules));
    assert.doesNotMatch(prompt, /\{\{char\}\}의 첫 대사|관계 장르: HL/);
    assert.match(build("profile", { game }).prompt, /게임 제목이 있으면 그대로/);
    assert.match(build("systemPrompt", { game }).prompt, /이름은 게임 제목/);
  });

  it("공개 정보 작성에서 비밀과 플레이어의 행동을 작성하지 않도록 구분한다", () => {
    for (const kind of ["profile", "details", "scenario"] as const) {
      for (const config of [game, undefined]) {
        const { system } = build(kind, { game: config });
        assert.match(system, /비밀, 암호, 결말을 노출하지 않는다/);
        assert.match(system, /플레이어의 발화·심리·행동은 대신 쓰지 않는다/);
      }
    }
  });
});

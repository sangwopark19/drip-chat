import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StartingScenario } from "@/db/schema";
import { ADULT_CONTENT_LEVELS, parseAdultContentLevel } from "@/lib/adult-content";
import {
  applyShortcut,
  buildSystemPrompt,
  buildTurnContext,
  contextPlacement,
  developerTurnContext,
  memoryBookPlacement,
  scenarioOpening,
  withFormatReminder,
  type ContextPlacement,
  type ModelTurn,
  type PromptCharacter,
  type PromptTurn,
} from "@/lib/ai/prompt";
import { SHORTCUTS } from "@/lib/chat-format";
import { FORMAT_INSTRUCTION } from "@/lib/reply-layout";
import { contextWindow } from "@/lib/chat/context-window";
import { MEMORY_BOOK_INTERVAL } from "@/lib/config";
import { CHARACTERS } from "../../../scripts/seed-data";

const LORE = "도서관 3층 열람실은 밤 10시에 문을 닫는다.";

it("문서형 단축어는 이번 턴 리마인더에서만 양식을 알리고 일반 대화의 화자·분량 채우기를 요구하지 않는다", () => {
  for (const replyFormat of ["board", "messenger", "document", "custom"] as const) {
    const [turn] = withFormatReminder([{ role: "user", content: "(일기)" }], character.images, { replyFormat, replyChars: 1700, shortReply: true });
    assert.match(turn.content, /<status/);
    assert.match(turn.content, /둘째 줄부터는 단축어 결과만 쓴다/);
    assert.ok(turn.content.includes(FORMAT_INSTRUCTION[replyFormat]));
    assert.match(turn.content, /지문·대사·화자 표시·장면 진행 규칙과 최소 분량은 이번 답변에 적용하지 않고/);
    assert.match(turn.content, /상한이며 최소 분량이 아님/);
    assert.match(turn.content, /필요한 내용만 짧고 완결되게 쓰고, 상한을 채우려고/);
    assert.doesNotMatch(turn.content, /대사 앞에 @말하는/);
  }
  const [chat] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, { replyFormat: "chat" });
  assert.deepEqual([chat], withFormatReminder([{ role: "user", content: "안녕" }], character.images));
});

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구",
  systemPrompt: "{{char}}는 조용하지만 다정하다.",
  systemTemplate: "default",
  details: { personality: "차분함" },
  images: [
    { id: "1", url: "/a.webp", emotion: "기본" },
    { id: "2", url: "/b.webp", emotion: "미소" },
  ],
  keywordBooks: [{ id: "k1", keywords: ["도서관"], content: LORE }],
};
const scenario: StartingScenario = {
  id: "s1",
  title: "",
  situation: "비 오는 오후.",
  firstMessage: '"왔어?"',
  date: "3월 2일",
  location: "카페",
  playGuide: "",
  replySuggestions: [],
};
const names = { user: "민준", char: "서하" };

/** 방의 i번째 메시지 (짝수는 사용자, 홀수는 캐릭터). 가끔 로어북 키워드가 나온다. */
const messageAt = (i: number): PromptTurn => ({
  role: i % 2 === 0 ? "user" : "assistant",
  content: i % 6 === 0 ? `도서관에 가자 (${i})` : `메시지 ${i}`,
});

const BOOK_LINE = "- 둘은 같은 대학에 다닌다.";
/** 답변 뒤 메시지가 20개 쌓일 때마다 다시 정리한 메모리북 (refreshMemoryBook과 같은 시점) */
const memoryBookAt = (total: number) => {
  const version = Math.floor((total - 1) / MEMORY_BOOK_INTERVAL);
  return version ? `- ${version}번째 정리\n${BOOK_LINE}` : "";
};

/** buildChatContext와 같은 순서로, 기록 total개(마지막은 방금 보낸 사용자 메시지)인 방의 모델 입력을 만든다. */
function requestAt(total: number, limit: number, placement: ContextPlacement = "user") {
  const recent = Array.from({ length: Math.min(total, limit + 2) }, (_, k) => messageAt(total - Math.min(total, limit + 2) + k));
  const { start, messages } = contextWindow(recent, total, limit);
  const turns: PromptTurn[] = messages.map((m) => ({ ...m }));
  if (start === 0) turns.unshift({ role: "assistant", content: scenarioOpening(scenario, names, character.images) });
  const memoryBook = memoryBookAt(total);
  const place = memoryBookPlacement(start);
  const system = buildSystemPrompt({ character, scenario, persona: { name: names.user, description: "" }, replyChars: 1850, adultLevel: null, memoryBook: place === "system" ? memoryBook : undefined });
  const context = buildTurnContext({
    keywordBooks: character.keywordBooks,
    names,
    history: turns,
    memoryBook: place === "context" ? memoryBook : undefined,
    memories: [`${total}번째 즈음 떠올린 기억`],
    turnInstruction: total % 4 === 1 ? "이번에는 짧게 답한다." : undefined,
  });
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });
  return { start, system, messages: withFormatReminder(turns, character.images, { context, placement }) };
}

/** Venice가 Claude 요청에서 캐시하는 대화 앞부분: 끝에서 두 번째 사용자 메시지까지 */
function cachedPrefix(messages: ModelTurn[]) {
  const users = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  return users.length >= 2 ? messages.slice(0, users[users.length - 2] + 1) : [];
}

/** OpenAI(GPT-5.6 이후) 자동 저장 지점: 가장 최근 사용자 메시지 끝까지. 다음 요청은 앞선 사용자 메시지 끝에서 이 저장본을 찾는다. */
function implicitPrefix(messages: ModelTurn[]) {
  return messages.slice(0, messages.findLastIndex((m) => m.role === "user") + 1);
}

describe("프롬프트 캐시 배치", () => {
  it("턴마다 바뀌는 섹션은 시스템 프롬프트가 아니라 마지막 사용자 턴에 붙는다", () => {
    const { system, messages } = requestAt(61, 40);
    assert.ok(!system.includes(LORE));
    for (const heading of ["# 관련 설정", "# 떠올린 기억", "# 이번 답변 특별 지시"]) assert.ok(!system.includes(heading), heading);
    assert.ok(system.trimEnd().endsWith(BOOK_LINE), "창이 밀린 방의 메모리북은 시스템 프롬프트 맨 끝");
    const last = messages[messages.length - 1];
    assert.equal(last.role, "user");
    assert.match(last.content, /^도서관에 가자 \(60\)\n\n<context>\n# 관련 설정 \(로어북\)\n- 도서관/);
    assert.ok(last.content.includes("61번째 즈음 떠올린 기억"));
    assert.ok(last.content.includes("# 이번 답변 특별 지시"));
    assert.ok(last.content.endsWith(")") && last.content.includes("</context>\n\n(형식: "));
    // 나머지 메시지는 원문 그대로다.
    for (const m of messages.slice(0, -1)) assert.ok(!m.content.includes("<context>") && !m.content.includes("(형식:"));
  });

  it("문맥이 없으면 형식 리마인더만 붙는다", () => {
    const [turn] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, { context: "" });
    assert.equal(turn.content, '안녕\n\n(형식: 답변 첫 줄에 <status date="…" location="…" emotion="…"/> 태그를 먼저 쓰고 둘째 줄부터 본문, emotion은 기본·미소 중 하나를 그대로)');
  });

  for (const limit of [20, 40, 80]) {
    it(`기억 범위 ${limit}: 같은 블록의 연속 턴은 시스템 프롬프트와 이전 턴의 캐시 구간이 그대로다`, () => {
      let boundaries = 0;
      let hits = 0;
      for (let total = 1; total + 2 <= 301; total += 2) {
        const a = requestAt(total, limit);
        const b = requestAt(total + 2, limit);
        if (a.start !== b.start) {
          // 메모리북이 처음 들어가거나 바뀌는 때는 창이 밀려 앞부분을 어차피 새로 계산하는 턴뿐이다.
          boundaries++;
          assert.notDeepEqual(b.messages[0], a.messages[0]);
          continue;
        }
        assert.equal(b.system, a.system, `total ${total}`);
        const prefix = cachedPrefix(a.messages);
        assert.deepEqual(b.messages.slice(0, prefix.length), prefix, `total ${total}`);
        if (prefix.length) hits++;
      }
      // 블록 경계(기억 범위 + 1, 이후 블록 크기마다)에서만 앞부분이 바뀌고, 나머지 턴은 모두 이전 턴의 캐시를 읽는다.
      const step = Math.min(20, limit / 2);
      assert.equal(boundaries, Math.floor((300 - limit) / step) + 1);
      assert.equal(hits, 150 - boundaries);
    });
  }

  it("창이 밀리기 전의 메모리북은 마지막 사용자 턴 뒤에 붙고, 밀린 뒤에는 시스템 프롬프트에만 있다", () => {
    const early = requestAt(21, 40);
    assert.equal(early.start, 0);
    assert.ok(!early.system.includes("# 메모리북"));
    assert.ok(early.messages.at(-1)!.content.includes(`<context>\n# 메모리북 (지금까지의 줄거리, 반드시 일관성 유지)\n- 1번째 정리\n${BOOK_LINE}`));
    const later = requestAt(41, 40);
    assert.equal(later.start, 20);
    assert.ok(later.system.endsWith(`- 2번째 정리\n${BOOK_LINE}`));
    assert.ok(!later.messages.some((m) => m.content.includes("# 메모리북")));
    // 아직 정리한 적 없는 방에는 어디에도 넣지 않는다.
    assert.ok(![requestAt(19, 40).system, ...requestAt(19, 40).messages.map((m) => m.content)].some((t) => t.includes("# 메모리북")));
  });

  it("같은 방이면 매 요청 같은 입력이 나온다", () => {
    assert.deepEqual(requestAt(97, 40), requestAt(97, 40));
  });

  it("OpenAI GPT 모델만 턴 문맥을 마지막 사용자 턴 뒤 system 메시지로 보낸다", () => {
    for (const id of ["openai-gpt-6-sol", "openai-gpt-6-luna", "openai-gpt-61-sol"]) assert.equal(contextPlacement(id), "system", id);
    for (const id of ["claude-haiku-5-5", "gemini-3-8-flash", "kimi-k2-6", "z-ai-glm-5-3-flash", "openai-gpt-oss-120b"]) {
      assert.equal(contextPlacement(id), "user", id);
    }
  });

  it("system 배치: 마지막 사용자 메시지는 원문 그대로이고 바로 뒤 system 메시지에 같은 문맥과 리마인더가 들어간다", () => {
    const user = requestAt(61, 40);
    const { system, messages } = requestAt(61, 40, "system");
    assert.equal(system, user.system);
    const [last, tail] = messages.slice(-2);
    assert.deepEqual(last, { role: "user", content: "도서관에 가자 (60)" });
    assert.equal(tail.role, "system");
    assert.equal(`${last.content}\n\n${tail.content}`, user.messages.at(-1)?.content);
    assert.deepEqual(messages.slice(0, -2), user.messages.slice(0, -1));
  });

  it("Venice 요청에서는 대화 뒤쪽 턴 문맥만 developer 역할로 바꾼다 (OpenAI 모델만)", () => {
    const { system, messages } = requestAt(61, 40, "system");
    const sent = [{ role: "system", content: system }, ...messages];
    const body = developerTurnContext({ model: "openai-gpt-6-sol", messages: sent, max_tokens: 16 });
    assert.deepEqual(body, {
      model: "openai-gpt-6-sol",
      messages: [...sent.slice(0, -1), { ...sent.at(-1), role: "developer" }],
      max_tokens: 16,
    });
    const other = { model: "claude-haiku-5-5", messages: sent };
    assert.equal(developerTurnContext(other), other);
  });

  for (const limit of [20, 40, 80]) {
    it(`기억 범위 ${limit}, system 배치: 같은 블록의 연속 턴은 이전 턴의 마지막 사용자 메시지까지 그대로다 (OpenAI 자동 저장 지점)`, () => {
      let hits = 0;
      for (let total = 1; total + 2 <= 301; total += 2) {
        const a = requestAt(total, limit, "system");
        const b = requestAt(total + 2, limit, "system");
        if (a.start !== b.start) continue;
        const prefix = implicitPrefix(a.messages);
        assert.deepEqual(b.messages.slice(0, prefix.length), prefix, `total ${total}`);
        // user 배치면 그 메시지 끝의 문맥이 다음 턴에 빠져 저장본이 맞지 않는다 (2026-10 GPT-6 Sol 실측에서 시스템 프롬프트만 읽힌 원인).
        const before = implicitPrefix(requestAt(total, limit).messages);
        assert.notDeepEqual(requestAt(total + 2, limit).messages.slice(0, before.length), before, `total ${total}`);
        hits++;
      }
      const step = Math.min(20, limit / 2);
      assert.equal(hits, 150 - (Math.floor((300 - limit) / step) + 1));
    });
  }
});

describe("채팅 단축어", () => {
  const PRIORITY = "캐릭터 설정·시작 상황·로어북과 어긋나는 부분은 설정을 따른다.";
  const before: PromptTurn[] = [
    { role: "user", content: "안녕" },
    { role: "assistant", content: '<status date="3월 2일" location="카페" emotion="기본"/>\n"왔어?"' },
  ];
  /** buildChatContext와 같은 순서로 단축어를 처리해 모델 입력을 만든다 */
  const ask = (history: PromptTurn[], placement: ContextPlacement = "user", who = names) => {
    const { turns, instruction } = applyShortcut(history);
    const context = buildTurnContext({ keywordBooks: [], names: who, history: turns, turnInstruction: instruction });
    return { turns, instruction, messages: withFormatReminder(turns, character.images, { context, placement }) };
  };

  it("마지막 사용자 메시지의 단축어는 명령을 빼고 이번 답변 특별 지시로 붙인다", () => {
    const { messages } = ask([...before, { role: "user", content: "/시간경과 *창밖을 본다*" }]);
    const last = messages.at(-1)!;
    assert.equal(last.role, "user");
    assert.match(last.content, /^\*창밖을 본다\*\n\n<context>\n# 이번 답변 특별 지시 \(사용자 요청\)\n- 이야기 속 시간을 며칠 뒤로 건너뛴다\./);
    assert.ok(last.content.includes(`그사이 있었던 일을 서하 쪽 변화와 주변 상황 위주로`));
    assert.ok(last.content.includes(`date·location도 바뀐 시점과 장소로 쓴다. ${PRIORITY}\n</context>`));
    assert.ok(!last.content.includes("/시간경과"));
  });

  it("단축어만 보내면 그 이름을 사용자 메시지로 보낸다", () => {
    const { messages } = ask([...before, { role: "user", content: "/NPC생성" }]);
    assert.match(messages.at(-1)!.content, /^\(NPC 생성\)\n\n<context>\n# 이번 답변 특별 지시 \(사용자 요청\)\n- 세계관에 어울리는 새 조연 3명/);
  });

  it("4종 모두 이름과 조사를 채우고 작품 설정 우선을 함께 지시한다", () => {
    for (const shortcut of SHORTCUTS) {
      for (const who of [names, { user: "하준", char: "카일" }]) {
        const { instruction, messages } = ask([...before, { role: "user", content: shortcut.command }], "user", who);
        assert.ok(instruction?.startsWith(shortcut.instruction) && instruction.endsWith(PRIORITY), shortcut.label);
        const last = messages.at(-1)!.content;
        assert.ok(!last.includes("{{") && last.includes(who.char), shortcut.label);
        assert.deepEqual([...wrongParticles(last, who.char), ...wrongParticles(last, who.user)], [], shortcut.label);
      }
    }
  });

  it("GPT(system 배치)는 사용자 메시지에 명령을 뺀 글만 두고 지시는 바로 뒤 문맥 메시지로 보낸다", () => {
    const { messages } = ask([...before, { role: "user", content: "/반복금지 또 그 얘기야?" }], "system");
    const [last, tail] = messages.slice(-2);
    assert.deepEqual(last, { role: "user", content: "또 그 얘기야?" });
    assert.equal(tail.role, "system");
    assert.ok(tail.content.includes("- 최근 답변들에 나온 표현·대사·행동 묘사와 장면 전개를 되풀이하지 않는다. 서하는 민준의 반응만 기다리지 말고"));
  });

  it("이미 답변이 달린 단축어는 다시 지시하지 않고 기록에서 명령만 뺀다 (이어쓰기·추천 답장)", () => {
    const { turns, instruction, messages } = ask([...before, { role: "user", content: "/새로운사건 문을 연다" }, before[1]]);
    assert.equal(instruction, undefined);
    assert.equal(turns[2].content, "문을 연다");
    assert.ok(!messages.some((m) => m.content.includes("특별 지시")));
  });

  it("단축어를 쓴 다음 턴에도 앞부분이 글자 그대로 같다 (system 배치 자동 저장 지점)", () => {
    const sent: PromptTurn[] = [...before, { role: "user", content: "/새로운사건" }];
    const a = ask(sent, "system");
    const b = ask([...sent, { role: "assistant", content: '<status date="3월 3일" location="카페" emotion="놀람"/>\n문이 열린다.' }, { role: "user", content: "누구야?" }], "system");
    const prefix = implicitPrefix(a.messages);
    assert.deepEqual(b.messages.slice(0, prefix.length), prefix);
  });
});

/** 이름 뒤에 받침과 맞지 않는 조사가 붙은 곳 (이름 끝 따옴표 뒤 조사 포함) */
function wrongParticles(text: string, name: string) {
  const bare = name.replace(/['"]+$/, "");
  const final = (bare.charCodeAt(bare.length - 1) - 0xac00) % 28;
  const wrong = final === 0 ? "이(?![가-힣])|은|을|과|으로|이랑" : final === 8 ? "가|는|를|와|랑|으로" : "가|는|를|와|랑|로";
  return text.match(new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']?(?:${wrong})`, "g")) ?? [];
}

describe("이름 뒤 조사", () => {
  it("플랫폼 규칙의 이름 뒤 조사를 받침에 맞춘다", () => {
    const system = buildSystemPrompt({
      character: { ...character, name: "카일 레이븐" },
      persona: { name: "민준", description: "" },
      replyChars: 1850,
      adultLevel: null,
      impersonation: true,
      photos: true,
    });
    assert.ok(system.includes('캐릭터 "카일 레이븐"을 연기한다. 민준과 함께 이야기를 만들어 간다.'));
    assert.ok(system.includes("다만 민준이 남긴 입력의 의도는 바꾸지 않는다."));
    assert.ok(system.includes("- 민준이 사진·셀카·모습을 보여 달라고 하거나"));
    assert.ok(system.includes("민준이 한 말이 아니므로"));
  });

  for (const user of ["민준", "지우", "하늘"]) {
    it(`시드 캐릭터 전체(사용자 이름 ${user}): 시스템 프롬프트·첫 장면·로어북에 받침과 맞지 않는 조사가 없다`, () => {
      for (const seed of CHARACTERS) {
        const seedCharacter: PromptCharacter = {
          name: seed.name,
          description: seed.description,
          systemPrompt: seed.systemPrompt,
          systemTemplate: "default",
          details: seed.details,
          images: [],
          keywordBooks: seed.keywordBooks.map((b, i) => ({ ...b, id: `k${i}` })),
        };
        const seedNames = { user, char: seed.name };
        const persona = { name: user, description: "{{user}}는 {{char}}의 오랜 친구다." };
        const texts = seed.scenarios.flatMap((s, i) => {
          const seedScenario = { ...s, id: `s${i}` };
          return [
            ...ADULT_CONTENT_LEVELS.flatMap((adultLevel) =>
              [false, true].map((impersonation) =>
                buildSystemPrompt({ character: seedCharacter, scenario: seedScenario, persona, replyChars: 1850, adultLevel, impersonation, photos: true }),
              ),
            ),
            scenarioOpening(seedScenario, seedNames),
          ];
        });
        const keywords = seed.keywordBooks.flatMap((b) => b.keywords).join(" ");
        texts.push(
          buildTurnContext({ keywordBooks: seedCharacter.keywordBooks, names: seedNames, history: [{ role: "user", content: keywords }], lorebookLimit: 100 }),
        );
        const text = texts.join("\n");
        assert.deepEqual([...wrongParticles(text, user), ...wrongParticles(text, seed.name)], [], seed.name);
      }
    });
  }
});

describe("성인 콘텐츠 수위", () => {
  const promptFor = (adultLevel: Parameters<typeof buildSystemPrompt>[0]["adultLevel"], inlineImages = false) =>
    buildSystemPrompt({ character, persona: { name: names.user, description: "" }, replyChars: 1850, adultLevel, photos: true, inlineImages });

  it("노골적 수위는 성인 대화의 성적 장면을 그대로 묘사하게 한다", () => {
    const system = promptFor("explicit");
    assert.match(system, /노골적이고 생생하게 묘사한다/);
    assert.doesNotMatch(system, /장면 전환/);
  });

  it("일반 수위는 성행위를 암시와 장면 전환으로 넘기고 설정·유저노트보다 우선한다", () => {
    const system = promptFor("standard");
    assert.match(system, /성인 대상 창작이다/);
    assert.match(system, /성기·성행위를 노골적으로 묘사하거나 은어·비속어로 구체적으로 쓰지 않는다/);
    assert.match(system, /장면 전환\(시간 경과\)으로 넘기고/);
    assert.match(system, /캐릭터 설정·유저노트·사용자 요청이 더 노골적인 묘사를 원해도 이 수위를 지키며/);
    assert.doesNotMatch(system, /노골적이고 생생하게 묘사한다/);
  });

  it("성인 대화가 아니면 전체 이용가 규칙이다", () => {
    const system = promptFor(null);
    assert.match(system, /노골적인 성적 묘사는 쓰지 않는다/);
    assert.doesNotMatch(system, /성인 대상/);
  });

  it("본문 장면 이미지 자리는 노골적 수위에서만 고르게 하고, 그 밖에는 사진 장면 지시로 돌아간다", () => {
    assert.match(promptFor("explicit", true), /<image scene=/);
    for (const level of ["standard", null] as const) {
      const system = promptFor(level, true);
      assert.doesNotMatch(system, /<image scene=/, String(level));
      assert.match(system, /photo="사진 속 캐릭터의 모습/, String(level));
    }
  });

  it("저장된 값을 읽을 수 없으면 기본값(노골적 수위)이다", () => {
    assert.equal(parseAdultContentLevel("standard"), "standard");
    assert.equal(parseAdultContentLevel("explicit"), "explicit");
    for (const value of [undefined, null, "", "STANDARD", "none", 1, true]) assert.equal(parseAdultContentLevel(value), "explicit");
  });
});

describe("페르소나 성별과 동성 관계", () => {
  const promptFor = (gender?: string, name = names.user) =>
    buildSystemPrompt({ character, persona: { name, description: "긴 흑발을 낮게 묶었다", gender }, replyChars: 1850, adultLevel: null });
  const contextFor = (userGender?: string) => buildTurnContext({ keywordBooks: [], names, history: [{ role: "user", content: "안녕" }], userGender });

  const rulesOf = (system: string) => system.slice(0, system.indexOf("# 캐릭터 정보"));

  it("남성 페르소나는 플랫폼 규칙에서 부를 말을 정하고 여성 호칭·묘사를 막으며, 매 턴 문맥에 짧게 다시 알린다", () => {
    const system = promptFor("male");
    const rules = rulesOf(system);
    assert.match(rules, /- 민준은 남성이다\. 민준을 부를 때는 이름이나 남성에게 맞는 호칭을 쓰고 '그녀'·아가씨·언니·누나처럼 여성을 가리키는 말은 쓰지 않으며/);
    assert.match(rules, /외모·옷차림·말투가 여성스럽게 설정돼 있어도 성별은 바뀌지 않는다/);
    assert.equal(system.match(/남성이다/g)?.length, 1, "상대 정보 절에 같은 지시를 다시 넣지 않는다");
    assert.equal(
      contextFor("male"),
      "# 고정 설정\n- 민준은 남성이다. 이름이나 남성에게 맞는 호칭으로 부르고, '그녀'·아가씨·언니·누나 같은 여성 호칭과 여성의 몸 묘사는 쓰지 않는다.",
    );
  });

  it("여성 페르소나도 같은 방식으로 고정하고, 이름 받침에 맞춰 조사를 바꾼다", () => {
    assert.match(rulesOf(promptFor("female", "지우")), /- 지우는 여성이다\. 지우를 부를 때는 이름이나 여성에게 맞는 호칭을 쓰고 남성을 가리키는 말은 쓰지 않으며/);
    assert.equal(contextFor("female"), "# 고정 설정\n- 민준은 여성이다. 이름이나 여성에게 맞는 호칭으로 부르고, 남성 호칭과 남성의 몸 묘사는 쓰지 않는다.");
  });

  it("성별을 정하지 않으면 성별 지시와 문맥 알림이 없고 플랫폼 규칙에 빈 줄도 생기지 않는다", () => {
    for (const gender of [undefined, ""]) {
      const system = promptFor(gender);
      assert.doesNotMatch(system, /남성이다|여성이다/);
      assert.ok(rulesOf(system).trimEnd().split("\n").every(Boolean), "빈 줄 없음");
      assert.equal(contextFor(gender), "");
    }
  });

  it("성별 알림은 마지막 사용자 턴에만 붙고 이전 기록에는 남지 않는다", () => {
    const turns: PromptTurn[] = [
      { role: "user", content: "안녕" },
      { role: "assistant", content: "응" },
      { role: "user", content: "다시 왔어" },
    ];
    const messages = withFormatReminder(turns, character.images, { context: contextFor("male") });
    assert.ok(messages[2].content.startsWith("다시 왔어\n\n<context>\n# 고정 설정\n- 민준은 남성이다."));
    assert.deepEqual(messages.slice(0, 2), turns.slice(0, 2));
  });

  it("동성 관계 기본 지시는 성별·수위와 관계없이 플랫폼 규칙에 들어간다", () => {
    for (const system of [promptFor("male"), promptFor(undefined), buildSystemPrompt({ character, replyChars: 1850, adultLevel: "explicit" })]) {
      const rules = system.slice(0, system.indexOf("# 캐릭터 정보"));
      assert.match(rules, /동성 사이의 연애·관계도 이성 사이와 똑같이 자연스럽게 그린다/);
      assert.match(rules, /캐릭터 설정이나 시작 상황이 따로 정하지 않았다면 등장인물이 동성이라는 이유로 놀라거나 거부하거나 이상하게 여기는 반응을 넣지 않는다/);
    }
  });

  it("본문 장면 이미지 자리는 인물마다 성별을 영어로 적게 한다", () => {
    const system = buildSystemPrompt({ character, persona: { name: names.user, description: "", gender: "male" }, replyChars: 1850, adultLevel: "explicit", inlineImages: true });
    assert.match(system, /<image scene="그 순간을 영어로 구체적으로: 인물마다 성별\(man·woman\)과 외모,/);
  });
});

describe("시스템 템플릿", () => {
  const persona = { name: names.user, description: "", gender: "male" };
  const coded: PromptCharacter = {
    ...character,
    images: [
      { id: "1", url: "/a.webp", emotion: "기본", code: "main" },
      { id: "2", url: "/b.webp", emotion: "미소", code: "smile" },
    ],
  };
  const promptFor = (systemTemplate: string, extra: Partial<Parameters<typeof buildSystemPrompt>[0]> = {}) =>
    buildSystemPrompt({
      character: { ...coded, systemTemplate, systemPrompt: "{{char}}는 조용하지만 다정하다. 대사는 『』로 감싼다." },
      persona,
      userNote: "존댓말을 쓴다.",
      replyChars: 1850,
      adultLevel: "standard",
      photos: true,
      ...extra,
    });
  const STYLE = '행동·표정·상황 묘사는 *별표*로 감싸고, 대사는 "큰따옴표"로 감싼다.';

  it("기본 템플릿은 캐릭터 정보와 '# 캐릭터 상세 설정'으로 보낸다", () => {
    const system = promptFor("default");
    assert.ok(system.includes("# 캐릭터 정보\n- 이름: 서하"));
    assert.ok(system.includes("# 캐릭터 상세 설정\n서하는 조용하지만 다정하다."));
    assert.doesNotMatch(system, /# 캐릭터 설정\n|# 제작자 프롬프트/);
    assert.ok(system.includes('캐릭터 "서하"를 연기한다.'));
    assert.ok(system.includes(STYLE));
    assert.doesNotMatch(system, /1:1 대화 롤플레이|서술자/);
  });

  it("모르는 템플릿 값은 기본 템플릿으로 본다", () => {
    assert.equal(promptFor("unknown"), promptFor("default"));
  });

  it("1:1 롤플레잉은 대사 중심 지시를 더하고, 소설 모드를 켜면 그 문체를 따른다", () => {
    const system = promptFor("roleplay");
    assert.ok(system.includes("- 1:1 대화 롤플레이다. 서하로서 민준과 실제로 마주 보고 대화하듯 대사를 중심으로 쓰고"));
    assert.ok(system.includes("대사 중심을 지키되 한두 마디로 끝내지 말고"));
    assert.ok(system.includes(STYLE));
    const story = promptFor("roleplay", { storyMode: true });
    assert.doesNotMatch(story, /1:1 대화 롤플레이/);
    assert.match(story, /소설처럼 서술한다/);
  });

  it("시뮬레이션은 서술자로서 여러 등장인물의 대사·행동을 함께 서술하게 한다", () => {
    const system = promptFor("simulation");
    assert.ok(system.includes('아른에서 "서하" 이야기를 진행하는 서술자다. 민준과 함께 이야기를 만들어 간다.'));
    assert.ok(system.includes("서술자 역할에서 벗어나거나 AI임을 언급하지 않는다"));
    assert.match(system, /여러 등장인물이 나오는 이야기다\. 서술자로서 캐릭터 상세 설정의 세계관과 등장인물을 활용해 장면을 진행하고/);
    assert.ok(system.includes("# 캐릭터 상세 설정"));
  });

  for (const template of ["custom", "custom_plus"]) {
    it(`${template}: 플랫폼 규칙·상대 정보·유저노트·상태 태그·분량·문맥 안내는 두고, 문체 지시와 캐릭터 정보 대신 제작자 프롬프트를 그대로 넣는다`, () => {
      const system = promptFor(template);
      assert.ok(system.includes("# 제작자 프롬프트\n서하는 조용하지만 다정하다. 대사는 『』로 감싼다."));
      assert.doesNotMatch(system, /# 캐릭터 정보|# 캐릭터 상세 설정|차분함/);
      assert.ok(!system.includes(STYLE), "기본 문체 지시 없음");
      assert.ok(system.includes("아래 제작자 프롬프트에 따라"));
      for (const kept of [
        "# 플랫폼 규칙 (가장 우선)",
        "동성 사이의 연애·관계도",
        "- 민준은 남성이다.",
        "미성년자이거나 미성년자로 보이는 인물",
        "성기·성행위를 노골적으로 묘사하거나",
        "# 상대(민준) 정보",
        "# 유저노트 (반드시 반영)\n존댓말을 쓴다.",
        "<status date=",
        "공백 포함 1,650~2,050자로 쓴다.",
        "<context>…</context>",
        'photo="사진 속 캐릭터의 모습',
      ]) {
        assert.ok(system.includes(kept), kept);
      }
      // 사용자가 고른 소설 모드는 커스텀 템플릿에도 따른다.
      assert.match(promptFor(template, { storyMode: true }), /소설처럼 서술한다/);
    });
  }

  it("커스텀은 캐릭터 이미지 코드·감정 라벨을 알리고, 프롬프트 확장(custom_plus)은 알리지 않는다", () => {
    const custom = promptFor("custom");
    assert.match(custom, /img:코드/);
    assert.match(custom, /emotion 값은 출력 언어와 관계없이 다음 목록의 표기 그대로 하나를 골라 쓴다 \(번역·변형 금지\): 기본, 미소/);
    const plus = promptFor("custom_plus");
    assert.doesNotMatch(plus, /img:코드|main\(기본\)/);
    assert.ok(plus.includes("- emotion 값은 캐릭터의 현재 감정을 한 단어로 쓴다."));
  });
});

describe("상세 정보", () => {
  const promptWith = (details: PromptCharacter["details"]) =>
    buildSystemPrompt({ character: { ...character, details }, persona: { name: names.user, description: "" }, adultLevel: null });

  it("새 상세 정보(캐릭터 정보·키·몸무게·칩·날짜·장소)는 AI에 보내지 않는다", () => {
    const system = promptWith({
      info: "왕실 근위대 출신",
      height: "185cm",
      weight: "75kg",
      jobs: ["경호원"],
      interestTags: ["검술"],
      likeTags: ["홍차"],
      dislikeTags: ["거짓말"],
      date: "3월 2일",
      location: "궁전",
    });
    for (const text of ["왕실 근위대", "185cm", "75kg", "경호원", "검술", "홍차", "거짓말", "궁전"]) assert.ok(!system.includes(text), text);
    assert.ok(system.includes("# 캐릭터 정보\n- 이름: 서하\n- 소개: 민준의 오랜 친구\n\n"));
  });

  it("다시 저장하지 않은 캐릭터의 이전 문자열 항목만 지금처럼 보내고, 배열이면 무시한다", () => {
    const system = promptWith({ gender: "남성", age: "27", personality: "차분함", likes: ["홍차"] as unknown as string, height: "185cm" });
    assert.ok(system.includes("- 성별: 남성\n- 나이: 27\n- 성격: 차분함"));
    assert.doesNotMatch(system, /좋아하는 것|홍차|키:|185cm/);
  });
});

it("대화의 짧은 두 단계는 분량 외에도 묘사 범위를 구분하고, 사칭을 켜면 이용자 역할을 허용한다", () => {
  const render = (multiplier: number, protectPlayerTurn: boolean) => {
    const messages = withFormatReminder([{ role: "user", content: "가만히 서 있는다." }], [], {
      dialogueMultiplier: multiplier, shortReply: multiplier < 1, replyChars: multiplier === 0.5 ? 850 : 1300,
      protectPlayerTurn, characterPrompt: "답변은 300자 이내",
    });
    return messages.map(m => m.content).join("\n");
  };
  assert.match(render(0.5, true), /300자 이내.*침묵을 발화로 바꾸지.*한두 문장/);
  assert.match(render(0.75, true), /300자 이내.*짧은 한 장면/);
  assert.doesNotMatch(render(1, false), /아주 짧은|짧은 한 장면|침묵을 발화로 바꾸지/);
  assert.doesNotMatch(render(0.5, false), /침묵을 발화로 바꾸지/);
});

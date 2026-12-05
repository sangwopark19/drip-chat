import type { CharacterImage, StartingScenario } from "@/db/schema";
import {
  buildSystemPrompt,
  buildTurnContext,
  scenarioOpening,
  withFormatReminder,
  type PromptCharacter,
  type PromptInput,
  type PromptTurn,
} from "@/lib/ai/prompt";
import { SYSTEM_TEMPLATES } from "@/lib/system-template";

/*
 * 인물 카드가 없는 작품의 프롬프트 스냅샷 입력.
 * 인물 카드를 넣기 전 main(77b513d)의 출력으로 castless-prompts.json을 만들었고, 시험(castless-snapshot.test.ts)이 지금 출력과 글자 그대로 비교한다.
 * 기존 작품의 시스템 프롬프트·턴 문맥·형식 리마인더가 한 글자라도 바뀌면 그 작품들의 프롬프트 캐시를 새로 쓰게 된다.
 * 일부러 바꿀 때만 scripts/castless-snapshot.ts로 다시 만든다.
 */

const images: CharacterImage[] = [
  { id: "i0", url: "/seed/cover.webp", emotion: "표지", code: "cover" },
  { id: "i1", url: "/seed/a.webp", emotion: "기본", code: "base1" },
  { id: "i2", url: "/seed/b.webp", emotion: "미소", code: "smile" },
  { id: "i3", url: "/seed/c.webp", emotion: "눈물", hidden: true, code: "tears" },
];

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구. 골목 끝 서점을 지킨다.",
  systemPrompt:
    "{{char}}는 조용하지만 다정하다.\n\n### 등장인물 · 민재\n- 별칭: 민 선배\n- 관계와 호칭: {{user}}를 후배라고 부른다.\n- 대표 대사: 야, 또 왔냐.",
  systemTemplate: "default",
  details: { personality: "차분함", jobs: ["📚 서점 주인"], info: "프로필에만 보이는 정보" },
  images,
  keywordBooks: [
    { id: "k1", title: "도서관", keywords: ["도서관"], content: "도서관 3층 열람실은 밤 10시에 문을 닫는다." },
    { id: "k2", keywords: ["열쇠", "다락"], content: "{{char}}는 다락방 열쇠를 {{user}}에게만 맡긴다." },
  ],
};

const scenario: StartingScenario = {
  id: "s1",
  title: "기본 설정",
  situation: "비 오는 오후, {{user}}가 서점 문을 연다.",
  firstMessage: '*책을 덮으며* "왔어?"',
  date: "3월 2일 오후 4시",
  location: "골목 끝 서점",
  playGuide: "단골이 되어 보세요.",
  replySuggestions: ["안녕"],
};

const persona = { name: "민준", description: "{{char}}의 대학 동기. 키가 크다." };

const base: PromptInput = {
  character,
  scenario,
  persona,
  userNote: "{{char}}는 반말을 쓴다.",
  replyChars: 1850,
  adultLevel: null,
  memoryBook: "- 둘은 같은 대학에 다닌다.\n- 서점은 재개발 구역에 있다.",
};

const history: PromptTurn[] = [
  { role: "assistant", content: '<status date="3월 2일 오후 4시" location="골목 끝 서점" emotion="기본"/>\n*책을 덮으며* "왔어?"' },
  { role: "user", content: "도서관에 같이 갈래? 다락 열쇠도 챙기고." },
  { role: "assistant", content: '<status date="3월 2일 오후 5시" location="골목 끝 서점" emotion="미소"/>\n"그래, 가자."' },
  { role: "user", content: "민재 선배도 부를까?" },
];

/** 이름 → 프롬프트 출력. 키 순서와 내용이 castless-prompts.json과 같아야 한다 */
export function castlessCases(): Record<string, string> {
  const out: Record<string, string> = {};

  for (const template of SYSTEM_TEMPLATES) {
    const c = { ...character, systemTemplate: template };
    out[`system/${template}/base`] = buildSystemPrompt({ ...base, character: c });
    out[`system/${template}/story`] = buildSystemPrompt({ ...base, character: c, storyMode: true });
    out[`system/${template}/photos-impersonation-en`] = buildSystemPrompt({
      ...base,
      character: c,
      photos: true,
      impersonation: true,
      language: "en",
      persona: { ...persona, gender: "male" },
    });
    out[`system/${template}/explicit-inline`] = buildSystemPrompt({
      ...base,
      character: c,
      adultLevel: "explicit",
      photos: true,
      inlineImages: true,
      persona: { ...persona, gender: "female" },
    });
  }
  out["system/default/minimal"] = buildSystemPrompt({
    character: { ...character, details: {}, images: [], keywordBooks: [], systemPrompt: "" },
    adultLevel: "standard",
  });
  out["system/default/no-scenario-no-length"] = buildSystemPrompt({ character, persona: { name: "", description: "" }, adultLevel: null });
  out["system/default/short-limit"] = buildSystemPrompt({
    ...base,
    character: { ...character, systemPrompt: "답변은 300자 이내, 3문장 이내로 쓴다." },
  });
  out["system/default/single-image"] = buildSystemPrompt({ ...base, character: { ...character, images: images.slice(0, 2) } });

  const names = { user: persona.name, char: character.name };
  out["context/lore-memory-instruction-gender"] = buildTurnContext({
    keywordBooks: character.keywordBooks,
    names,
    history,
    memories: ["둘은 작년 겨울 처음 만났다.", "{{user}}는 고양이를 무서워한다."],
    turnInstruction: "이번에는 {{char}}가 먼저 화제를 바꾼다.",
    userGender: "male",
  });
  out["context/applied-lore"] = buildTurnContext({ keywordBooks: character.keywordBooks, names, history, appliedLore: [character.keywordBooks[1]] });
  out["context/lore-limit-1"] = buildTurnContext({ keywordBooks: character.keywordBooks, names, history, lorebookLimit: 1 });
  out["context/empty"] = buildTurnContext({ keywordBooks: [], names: { user: " ", char: character.name }, history: [] });

  const context = out["context/lore-memory-instruction-gender"];
  const reminder = (options: Parameters<typeof withFormatReminder>[2], shown = images) =>
    JSON.stringify(withFormatReminder(history, shown, options));
  out["reminder/user"] = reminder({ context, placement: "user", replyChars: 1850, characterPrompt: character.systemPrompt });
  out["reminder/system"] = reminder({ context, placement: "system", replyChars: 1850, characterPrompt: character.systemPrompt });
  out["reminder/photos"] = reminder({ context: "", photos: true, replyChars: 925 });
  out["reminder/inline-images"] = reminder({ photos: true, inlineImages: true });
  out["reminder/short-limit"] = reminder({ context, replyChars: 1850, characterPrompt: "답변은 300자 이내, 3문장 이내로 쓴다." });
  out["reminder/no-images"] = reminder({ context }, []);
  out["reminder/no-user-turn"] = JSON.stringify(withFormatReminder([history[0]], images, { context }));

  out["opening/images"] = scenarioOpening(scenario, names, images);
  out["opening/no-images"] = scenarioOpening(scenario, names);
  out["opening/no-first-message"] = scenarioOpening({ ...scenario, firstMessage: "", date: "", location: "" }, names, images.slice(2));
  out["opening/empty"] = scenarioOpening({ ...scenario, situation: " ", firstMessage: "" }, names, images);
  out["opening/none"] = scenarioOpening(null, names, images);
  return out;
}

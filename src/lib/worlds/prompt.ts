import type { KeywordBook } from "@/db/schema";

/*
 * 세계관(여러 작품이 공유하는 설정 글·로어북)을 프롬프트에 넣는 규칙. 본 채팅(lib/chat/context.ts)과 제작 화면의 채팅 테스트가 같이 쓴다.
 * 세계관을 연결하지 않은 작품은 이 파일을 거쳐도 프롬프트가 글자 그대로 같다(prompt-baseline.test.ts).
 */

/** 프롬프트에 쓰는 세계관. 연결한 작품의 제작자 것만 넘긴다(lib/worlds/linked.ts) */
export type PromptWorld = { name: string; prompt: string; keywordBooks: KeywordBook[] };

/**
 * 시스템 프롬프트의 세계관 절. 캐릭터 절 바로 앞에 둔다(buildSystemPrompt).
 * 세계관을 고칠 때만 바뀌어, 대화 중에는 시스템 프롬프트 캐시가 그대로 유지된다. 설정 글이 비어 있으면(로어북만 쓰는 세계관) 넣지 않는다.
 */
export function worldSection(world: Pick<PromptWorld, "name" | "prompt"> | null | undefined, fill: (text: string) => string) {
  const text = world?.prompt.trim();
  if (!world || !text) return "";
  const name = world.name.replace(/\s+/g, " ").trim();
  return `# 세계관${name ? ` · ${name}` : ""}\n${fill(text)}`;
}

/** 채팅 테스트의 '적용된 로어북' 목록에서 세계관 항목을 구분하는 제목 머리말 (제목은 AI에 보내지 않는다) */
export const WORLD_LORE_PREFIX = "세계관 · ";

/**
 * 로어북 선택 대상: 작품 로어북 뒤에 세계관 로어북을 잇는다.
 * 세계관 항목도 로어북이라 같은 규칙으로 고르고(selectLorebook), 적용 개수 상한과 추가 차감(lorebookExtraCost)에 함께 센다.
 * 순서는 작품 항목이 먼저라, 한도에 걸리면 세계관 항목이 먼저 밀린다.
 */
export function withWorldLorebook(own: KeywordBook[], world: Pick<PromptWorld, "keywordBooks"> | null | undefined): KeywordBook[] {
  if (!world?.keywordBooks.length) return own;
  return [
    ...own,
    ...world.keywordBooks.map((book, index) => ({ ...book, title: `${WORLD_LORE_PREFIX}${book.title?.trim() || `로어북 ${index + 1}`}` })),
  ];
}

/** 대화 화면 설정에 보여 줄 로어북 수 (내용이 있는 항목만, 세계관 포함) */
export function lorebookEntryCount(own: KeywordBook[], world: Pick<PromptWorld, "keywordBooks"> | null | undefined) {
  return withWorldLorebook(own, world).filter((book) => book.content.trim()).length;
}

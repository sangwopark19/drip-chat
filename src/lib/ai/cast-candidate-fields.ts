import { z } from "zod";
import { parseCastBlocks, type CastCandidate } from "@/lib/cast-import";
import { CAST_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX, KEYWORD_BOOKS_MAX } from "@/lib/config";

const loose = (max: number) => z.string().max(max * 2).catch("");

export const castCandidatesRequest = z.object({
  name: loose(CHARACTER_NAME_MAX),
  systemPrompt: loose(CHARACTER_PROMPT_MAX),
  keywordBooks: z
    .array(z.object({ title: loose(100).optional(), keywords: z.array(z.string().max(100)).max(20).catch([]), content: loose(2000) }))
    .max(KEYWORD_BOOKS_MAX)
    .catch([]),
  existing: z.array(z.string().max(100)).max(CAST_MAX * 4).catch([]),
});

/** 개발용 모의 응답 (VENICE_API_KEY가 없을 때): 프롬프트의 등장인물 블록을 읽거나 예시 한 명을 돌려준다 */
export function mockCandidates(systemPrompt: string): CastCandidate[] {
  const blocks = parseCastBlocks(systemPrompt).map((block) => ({
    name: block.name,
    aliases: block.aliases,
    keywords: block.keywords,
    role: block.role,
    profile: block.profile,
    speech: block.speech,
    relations: block.relations,
  }));
  if (blocks.length) return blocks.slice(0, CAST_MAX);
  return [
    {
      name: "한별",
      aliases: ["별이"],
      keywords: ["옆 카페"],
      role: "옆 카페 사장. 두 사람 사이를 몰래 응원한다",
      profile: "수다스럽고 눈치가 빠르다. (모의 결과입니다.)",
      speech: '"어머, 또 왔네? 오늘은 뭐 마실래?"',
      relations: "",
    },
  ];
}

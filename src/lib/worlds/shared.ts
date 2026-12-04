import { z } from "zod";
import type { KeywordBook } from "@/db/schema";
import { KEYWORD_BOOKS_MAX } from "@/lib/config";
import { isEmptyKeywordBook, keywordBookSchema, type DraftKeywordBook, type DraftProblem } from "@/lib/validation/character";

/*
 * 세계관(조합형 제작): 제작자가 세계관 글과 로어북을 따로 만들어 여러 작품에 연결한다 (2026-12 제작자 피드백).
 * 화면(세계관 편집·작품의 세계관 연결)과 서버(lib/worlds/store.ts)가 같은 한도·검사 규칙을 쓴다.
 * 세계관을 고치면 연결한 모든 작품에 바로 반영되므로, 공개 중인 작품은 작품을 수정 등록할 때처럼 다시 심사한다(reviewedOnWorldChange).
 */

/** 제작자 한 명이 만들 수 있는 세계관 수 */
export const WORLDS_MAX = 20;
export const WORLD_NAME_MAX = 30;
/** 세계관 설정 글 한도. 작품의 상세 프롬프트(CHARACTER_PROMPT_MAX) 한도와 따로 센다 */
export const WORLD_PROMPT_MAX = 5_000;

const tooLong = (label: string, max: number) => `${label}: 최대 ${max.toLocaleString()}자까지 입력할 수 있어요`;

/** 세계관 이름은 시스템 프롬프트 절 제목에 한 줄로 들어가므로 줄바꿈·연속 공백을 한 칸으로 줄인다 */
const nameSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "세계관 이름을 입력해 주세요").max(WORLD_NAME_MAX, tooLong("세계관 이름", WORLD_NAME_MAX)));

export const worldInputSchema = z.object({
  name: nameSchema,
  prompt: z.string().trim().max(WORLD_PROMPT_MAX, tooLong("세계관 설정", WORLD_PROMPT_MAX)),
  /** 작품 로어북과 같은 한도 (항목 100개, 제목 20·키워드 5×20·내용 500) */
  keywordBooks: z.array(keywordBookSchema).max(KEYWORD_BOOKS_MAX, `로어북은 최대 ${KEYWORD_BOOKS_MAX}개까지 만들 수 있어요`),
});
export type WorldInput = z.infer<typeof worldInputSchema>;

export type WorldCheck = { ok: true; data: WorldInput } | { ok: false; message: string; problems: DraftProblem[] };

/**
 * 세계관 저장 검사. 세계관은 저장하면 연결한 작품에 바로 쓰이므로 임시 저장 없이 작품 등록과 같은 기준을 본다:
 * 빈 로어북은 버리고, 남은 항목은 제목·내용·키워드가 모두 있어야 한다. 로어북 문제는 로어북 편집기가 입력칸에 표시한다(problems).
 */
export function checkWorldInput(input: unknown): WorldCheck {
  const parsed = worldInputSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue): DraftProblem => {
      const [head, index] = issue.path;
      return { tab: head === "keywordBooks" ? "keyword" : "details", message: issue.message, ...(typeof index === "number" ? { index } : {}) };
    });
    return { ok: false, message: problems[0]?.message ?? "입력값을 확인하세요", problems };
  }
  const world = parsed.data;
  const problems: DraftProblem[] = [];
  // 화면의 목록 번호 그대로 표시하도록 빈 항목을 버리기 전의 순서로 센다.
  world.keywordBooks.forEach((book, index) => {
    if (isEmptyKeywordBook(book)) return;
    if (!book.title.trim()) problems.push({ tab: "keyword", index, field: "lorebookTitle", message: "로어북 제목을 입력해 주세요." });
    if (!book.content.trim()) problems.push({ tab: "keyword", index, field: "lorebookContent", message: "로어북 내용을 입력해 주세요." });
    if (book.keywords.length === 0) {
      problems.push({ tab: "keyword", index, field: "lorebookKeywords", message: "키워드는 최소 1개 이상이어야 합니다." });
    }
  });
  if (problems.length) return { ok: false, message: "세계관 로어북의 필수 항목을 입력해 주세요", problems };
  const keywordBooks = world.keywordBooks.filter((book) => !isEmptyKeywordBook(book));
  if (!world.prompt && keywordBooks.length === 0) {
    const message = "세계관 설정이나 로어북을 하나 이상 입력해 주세요";
    return { ok: false, message, problems: [{ tab: "details", message }] };
  }
  return { ok: true, data: { ...world, keywordBooks } };
}

/** 저장하는 로어북 모양 (작품 로어북과 같은 키 순서) */
export function storedWorldBooks(books: DraftKeywordBook[]): KeywordBook[] {
  return books.map((b) => ({ id: b.id, ...(b.title ? { title: b.title } : {}), keywords: [...b.keywords], content: b.content }));
}

/** 편집 화면용 로어북 (제목이 없던 항목에는 번호 제목을 붙인다) */
export function editableWorldBooks(books: KeywordBook[]): DraftKeywordBook[] {
  return books.map((b, i) => ({ id: b.id, title: b.title?.trim() || `로어북 ${i + 1}`, keywords: [...b.keywords], content: b.content }));
}

type WorldContent = { name: string; prompt: string; keywordBooks: KeywordBook[] };

const comparableBooks = (books: KeywordBook[]) => JSON.stringify(books.map((b) => [b.title ?? "", b.keywords, b.content]));

/** 모델에 들어가는 내용(이름·설정 글·로어북)이 바뀌었는지. 로어북 순서도 선택 순서라 내용에 든다 */
export function worldContentChanged(before: WorldContent, after: WorldContent) {
  return before.name !== after.name || before.prompt !== after.prompt || comparableBooks(before.keywordBooks) !== comparableBooks(after.keywordBooks);
}

/**
 * 세계관 내용이 바뀌면(수정·삭제) 다시 심사할 작품인지.
 * 작품 수정 등록과 같은 기준이다: 공개·링크 공개로 등록한 작품만 심사한다(비공개·임시 저장은 심사하지 않는다).
 * 반려된 작품은 반려 상태로 둔다. 세계관만 고쳐서 운영자 반려가 자동 심사로 풀리지 않게, 작품을 직접 다시 등록해야 재심사한다.
 */
export function reviewedOnWorldChange(c: { status: string; visibility: string; reviewStatus: string }) {
  return c.status === "published" && c.visibility !== "private" && c.reviewStatus !== "rejected";
}

/** 내 세계관 목록의 한 줄 */
export type WorldSummary = {
  id: string;
  name: string;
  promptLength: number;
  lorebookCount: number;
  /** 이 세계관을 연결한 내 작품 수 (삭제한 작품 제외) */
  linkedCount: number;
  updatedAt: string;
};

/** 세계관을 연결한 작품 */
export type LinkedWork = {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string;
  visibility: string;
  reviewStatus: string;
};

export type WorldDetail = {
  id: string;
  name: string;
  prompt: string;
  keywordBooks: DraftKeywordBook[];
  linked: LinkedWork[];
  updatedAt: string;
};

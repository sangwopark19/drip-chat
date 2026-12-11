import { z } from "zod";
import type { DevNoteItem } from "@/db/schema";

/*
 * 개발자 노트 공통 규칙 (서버·관리자 화면 공용).
 * 개발자 노트는 누구나 보는 페이지다. 이용자가 알아도 되는 변경만 쓴다.
 * - 쓰지 않는 것: 원가·마진·매출, AI 공급사·계약, 관리자 도구, 결제·정산 내부 처리, 보안 취약점 세부,
 *   데이터베이스 작업, 개인정보(이메일·전화번호·실명), 의견을 보낸 사람의 이름(본인 동의 없이), 확정되지 않은 날짜.
 * - 이메일·전화번호·PR 번호는 저장 자체를 막고, 나머지 위험 단어는 작성 화면에서 경고만 한다.
 */

export const DEV_NOTE_KINDS = ["new", "improve", "fix"] as const satisfies readonly DevNoteItem["kind"][];
export const DEV_NOTE_KIND_LABEL: Record<DevNoteItem["kind"], string> = { new: "새 기능", improve: "개선", fix: "고침" };

export const ROADMAP_STATUSES = ["building", "planned", "reviewing"] as const;
export type RoadmapStatus = (typeof ROADMAP_STATUSES)[number];
export const ROADMAP_STATUS_LABEL: Record<RoadmapStatus, string> = { building: "만드는 중", planned: "만들 예정", reviewing: "검토 중" };

export const DEV_NOTE_LIMITS = { title: 60, summary: 200, itemText: 200, items: 20, threads: 50, roadmapTitle: 60, roadmapDescription: 200 } as const;
/** 홈·사이드바에서 '새 소식'으로 보여 주는 기간 */
export const DEV_NOTE_FRESH_DAYS = 7;
/** 개발자 노트 머리말의 '최근 N일' 집계 기간 */
export const DEV_NOTE_STATS_DAYS = 30;

const BLOCKED: readonly { label: string; pattern: RegExp }[] = [
  { label: "이메일 주소", pattern: /[\w.+-]+@[\w-]+\.[\w.-]+/ },
  { label: "전화번호", pattern: /(?:^|[^\d])0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/ },
  { label: "PR·이슈 번호", pattern: /\b(?:PR|pull|issue)\s*#?\d+/i },
];

/** 저장을 막는 개인정보·내부 번호. 찾은 항목 이름을 돌려준다. */
export function blockedInfo(text: string): string[] {
  return BLOCKED.filter(({ pattern }) => pattern.test(text)).map(({ label }) => label);
}

const RISKY: readonly { label: string; words: readonly string[] }[] = [
  { label: "비용·수익", words: ["원가", "마진", "매출", "손익", "단가", "적자"] },
  { label: "AI 공급사·내부 서비스", words: ["venice", "openrouter", "vertex", "supabase", "vercel", "프롬프트 캐시"] },
  { label: "내부 작업", words: ["관리자 화면", "어드민", "마이그레이션", "데이터베이스", "db ", "크론", "운영 sql", "서버 로그"] },
  { label: "결제·정산 내부", words: ["pg사", "결제대행", "환불 처리", "정산 오류", "테스트 결제"] },
  { label: "보안 세부", words: ["취약점", "cve", "권고", "해킹", "우회"] },
  { label: "확정 안 된 일정", words: ["출시일", "까지 출시", "다음 주", "다음 달"] },
];

/** 쓰기 전에 다시 확인할 단어. 저장은 막지 않고 작성 화면에 경고로 보여 준다. */
export function riskyWords(text: string): string[] {
  const lower = `${text.toLowerCase()} `;
  return RISKY.filter(({ words }) => words.some((w) => lower.includes(w))).map(({ label }) => label);
}

const trimmed = (max: number, name: string) => z.string().trim().max(max, `${name}은(는) ${max}자 이하로 입력하세요`);

export const devNoteItemSchema = z.object({
  kind: z.enum(DEV_NOTE_KINDS),
  text: trimmed(DEV_NOTE_LIMITS.itemText, "변경 내용").min(1, "변경 내용을 입력하세요"),
  requested: z.boolean(),
});

export const devNoteSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: trimmed(DEV_NOTE_LIMITS.title, "제목").min(1, "제목을 입력하세요"),
    summary: trimmed(DEV_NOTE_LIMITS.summary, "요약"),
    items: z.array(devNoteItemSchema).min(1, "변경 내용을 한 줄 이상 적으세요").max(DEV_NOTE_LIMITS.items, `변경 내용은 ${DEV_NOTE_LIMITS.items}줄까지예요`),
    published: z.boolean(),
    publishedAt: z.iso.datetime({ offset: true, message: "날짜 형식이 올바르지 않아요" }).nullable(),
    threadIds: z.array(z.string().uuid()).max(DEV_NOTE_LIMITS.threads, `연결할 피드백은 ${DEV_NOTE_LIMITS.threads}개까지예요`),
  })
  .superRefine((note, ctx) => {
    const found = blockedInfo([note.title, note.summary, ...note.items.map((i) => i.text)].join("\n"));
    if (found.length) ctx.addIssue({ code: "custom", message: `개발자 노트에는 ${found.join("·")}을(를) 쓸 수 없어요` });
  });
export type DevNoteInput = z.input<typeof devNoteSchema>;

export const roadmapSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: trimmed(DEV_NOTE_LIMITS.roadmapTitle, "제목").min(1, "제목을 입력하세요"),
    description: trimmed(DEV_NOTE_LIMITS.roadmapDescription, "설명"),
    status: z.enum(ROADMAP_STATUSES),
    requested: z.boolean(),
    visible: z.boolean(),
    sortOrder: z.number().int("정렬 순서는 정수여야 해요").min(-10_000).max(10_000),
  })
  .superRefine((item, ctx) => {
    const found = blockedInfo(`${item.title}\n${item.description}`);
    if (found.length) ctx.addIssue({ code: "custom", message: `개발자 노트에는 ${found.join("·")}을(를) 쓸 수 없어요` });
  });
export type RoadmapInput = z.input<typeof roadmapSchema>;

/**
 * 노트 하나로 가는 링크. ?note=가 있으면 목록 첫 페이지 밖의 오래된 노트도 따로 읽어 맨 위에 보여 주고,
 * #note-<id>로 그 자리까지 스크롤한다(알림·홈 띠).
 */
export const devNoteHref = (id: string) => `/dev-notes?note=${id}#note-${id}`;

export function requestedCount(items: readonly DevNoteItem[]) {
  return items.filter((i) => i.requested).length;
}

/** 노트가 몇 년 몇 월 묶음인지 (서버·브라우저에서 같게 서울 날짜로 센다). */
export function devNoteMonth(date: Date) {
  const kst = new Date(date.getTime() + 9 * 3_600_000);
  const year = kst.getUTCFullYear();
  const month = kst.getUTCMonth() + 1;
  return { key: `${year}-${String(month).padStart(2, "0")}`, label: `${year}년 ${month}월` };
}

/** 최신순 노트를 순서를 지킨 채 이어진 월 묶음으로 나눈다. 빈 묶음은 만들지 않는다. */
export function splitByMonth<T extends { publishedAt: Date }>(notes: readonly T[]) {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const note of notes) {
    const { key, label } = devNoteMonth(note.publishedAt);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(note);
    else groups.push({ key, label, items: [note] });
  }
  return groups;
}

import { z } from "zod";
import type { SiteEvent } from "@/lib/events";

/*
 * 이벤트를 DB(site_events.data)와 관리 화면 편집 양식에 담는 JSON 꼴. 시각은 ISO 문자열이다.
 * 모양만 여기서 보고, 기간 순서나 크라운 상한 같은 등록 규칙은 lib/events.ts validateEvent가 본다.
 */

const when = z.iso.datetime({ offset: true, message: "날짜를 넣어 주세요" });
const text = (max: number, what: string) => z.string().trim().min(1, `${what}을(를) 넣어 주세요`).max(max, `${what}이(가) 너무 길어요`);
const href = z
  .string()
  .trim()
  .min(1, "버튼 주소를 넣어 주세요")
  .max(500)
  .refine((v) => (v.startsWith("/") && !v.startsWith("//")) || v.startsWith("https://"), "버튼 주소는 /로 시작하는 경로나 https:// 주소여야 해요");

const action = z.object({
  href,
  label: text(40, "버튼 글"),
  primary: z.boolean().optional(),
  until: when.optional(),
});

export const eventJsonSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "주소는 영문 소문자, 숫자, 하이픈만 써요").max(60),
  title: text(60, "제목"),
  summary: text(200, "한 줄 소개"),
  audience: z.enum(["작가", "이용자", "모두"]),
  image: z.object({
    src: z.string().trim().min(1, "그림을 올려 주세요").max(1000),
    alt: text(120, "그림 설명"),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  listedFrom: when,
  startsAt: when,
  endsAt: when,
  periodLabel: text(80, "기간 표시"),
  updates: z.array(z.object({ from: when, text: text(200, "안내") })).max(10).optional(),
  blocks: z.array(z.object({ heading: text(60, "묶음 제목"), lines: z.array(text(300, "안내 줄")).min(1, "안내 줄을 하나 이상 넣어 주세요").max(20) })).max(20),
  actions: z.array(action).max(4),
  reward: z
    .object({
      id: z.string().trim().regex(/^[a-z0-9-]{3,60}$/, "혜택 id는 영문 소문자, 숫자, 하이픈이에요"),
      label: text(40, "혜택 이름"),
      amount: z.number().int(),
      kind: z.enum(["dev", "bonus"]),
      expiresAt: when,
      opensAt: when,
      closesAt: when,
      cap: z.number().int(),
      question: text(80, "질문"),
      choices: z.array(z.object({ value: z.string().trim(), label: text(40, "고를 항목") })).max(8),
      notes: z.array(text(200, "설명 줄")).max(8),
      done: z.object({ message: text(200, "받은 뒤 문구"), action, hint: z.string().trim().max(200).optional() }),
      notify: z.object({ title: text(60, "알림 제목"), body: text(200, "알림 본문"), href }),
    })
    .optional(),
  contest: z
    .object({
      tag: text(30, "공모전 태그"),
      divisions: z
        .array(
          z.object({
            value: z.string().trim().regex(/^[a-z0-9-]{1,40}$/, "부문 값은 영문 소문자, 숫자, 하이픈이에요"),
            label: text(40, "부문 이름"),
            publishedFrom: when.optional(),
            publishedUntil: when,
            entryUntil: when,
            exclusiveOnly: z.boolean().optional(),
          }),
        )
        .max(6),
    })
    .optional(),
});

export type EventJson = z.infer<typeof eventJsonSchema>;

const d = (s: string) => new Date(s);
const dOpt = (s: string | undefined) => (s ? new Date(s) : undefined);
const iso = (x: Date) => x.toISOString();
const isoOpt = (x: Date | undefined) => (x ? x.toISOString() : undefined);

/** JSON → 이벤트. 모양이 틀리면 첫 문제를 문장으로 던진다 */
export function eventFromJson(input: unknown): SiteEvent {
  const parsed = eventJsonSchema.safeParse(input);
  if (!parsed.success) throw new EventShapeError(parsed.error.issues[0]?.message ?? "이벤트 내용이 올바르지 않아요");
  const j = parsed.data;
  return {
    ...j,
    listedFrom: d(j.listedFrom),
    startsAt: d(j.startsAt),
    endsAt: d(j.endsAt),
    updates: j.updates?.map((u) => ({ from: d(u.from), text: u.text })),
    actions: j.actions.map((a) => ({ ...a, until: dOpt(a.until) })),
    reward: j.reward && {
      ...j.reward,
      expiresAt: d(j.reward.expiresAt),
      opensAt: d(j.reward.opensAt),
      closesAt: d(j.reward.closesAt),
      done: { ...j.reward.done, action: { ...j.reward.done.action, until: dOpt(j.reward.done.action.until) }, hint: j.reward.done.hint || undefined },
    },
    contest: j.contest && {
      tag: j.contest.tag,
      divisions: j.contest.divisions.map((v) => ({ ...v, publishedFrom: dOpt(v.publishedFrom), publishedUntil: d(v.publishedUntil), entryUntil: d(v.entryUntil) })),
    },
  };
}

/** 이벤트 → JSON (DB에 넣고 편집 양식에 채운다) */
export function eventToJson(e: SiteEvent): EventJson {
  return {
    slug: e.slug,
    title: e.title,
    summary: e.summary,
    audience: e.audience,
    image: { ...e.image },
    listedFrom: iso(e.listedFrom),
    startsAt: iso(e.startsAt),
    endsAt: iso(e.endsAt),
    periodLabel: e.periodLabel,
    updates: e.updates?.map((u) => ({ from: iso(u.from), text: u.text })),
    blocks: e.blocks.map((b) => ({ heading: b.heading, lines: [...b.lines] })),
    actions: e.actions.map((a) => ({ href: a.href, label: a.label, primary: a.primary, until: isoOpt(a.until) })),
    reward: e.reward && {
      ...e.reward,
      expiresAt: iso(e.reward.expiresAt),
      opensAt: iso(e.reward.opensAt),
      closesAt: iso(e.reward.closesAt),
      choices: e.reward.choices.map((c) => ({ ...c })),
      notes: [...e.reward.notes],
      done: {
        message: e.reward.done.message,
        hint: e.reward.done.hint,
        action: { href: e.reward.done.action.href, label: e.reward.done.action.label, primary: e.reward.done.action.primary, until: isoOpt(e.reward.done.action.until) },
      },
      notify: { ...e.reward.notify },
    },
    contest: e.contest && {
      tag: e.contest.tag,
      divisions: e.contest.divisions.map((v) => ({
        value: v.value,
        label: v.label,
        publishedFrom: isoOpt(v.publishedFrom),
        publishedUntil: iso(v.publishedUntil),
        entryUntil: iso(v.entryUntil),
        exclusiveOnly: v.exclusiveOnly,
      })),
    },
  };
}

export class EventShapeError extends Error {}

/**
 * 받은 사람이 생긴 혜택에서 바꾸면 안 되는 것. 거래 설명 앞머리(label)로 받은 사람을 찾고,
 * 이미 받은 분과 같은 양·종류·항목을 받아야 공정하다. 인원 상한은 줄여도 받은 수보다 적을 수 없다.
 */
export function lockedRewardChanges(before: SiteEvent, after: SiteEvent, claimed: number): string[] {
  const a = before.reward;
  const b = after.reward;
  if (!a || claimed === 0) return [];
  if (!b) return ["받은 분이 있는 혜택은 지울 수 없어요"];
  const errors: string[] = [];
  if (a.id !== b.id) errors.push("혜택 id는 바꿀 수 없어요");
  if (a.label !== b.label) errors.push("받은 분이 있어 혜택 이름을 바꿀 수 없어요");
  if (a.amount !== b.amount) errors.push("받은 분이 있어 크라운 양을 바꿀 수 없어요");
  if (a.kind !== b.kind) errors.push("받은 분이 있어 크라운 종류를 바꿀 수 없어요");
  if (a.expiresAt.getTime() !== b.expiresAt.getTime()) errors.push("받은 분이 있어 크라운 유효기간을 바꿀 수 없어요");
  const pairs = (r: typeof a) => r.choices.map((c) => `${c.value}:${c.label}`).join("|");
  if (pairs(a) !== pairs(b)) errors.push("받은 분이 있어 고를 항목을 바꿀 수 없어요");
  if (b.cap < claimed) errors.push(`인원 상한은 이미 받은 ${claimed.toLocaleString()}명보다 적을 수 없어요`);
  return errors;
}

const at = (days: number, h: number, m = 0, s = 0) => {
  const d = new Date(Date.now() + days * 86_400_000 + 9 * 3_600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h - 9, m, s)).toISOString();
};

/** 새 이벤트 양식의 처음 값. 내일 0시에 시작해 2주 뒤 23:59:59에 끝난다 */
export function blankEvent(): EventJson {
  return {
    slug: "",
    title: "",
    summary: "",
    audience: "모두",
    image: { src: "", alt: "", width: 1600, height: 900 },
    listedFrom: at(1, 0),
    startsAt: at(1, 0),
    endsAt: at(14, 23, 59, 59),
    periodLabel: "",
    updates: [],
    blocks: [{ heading: "알아 두세요", lines: [""] }],
    actions: [],
  };
}


const PLACEHOLDER = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#2a2a2e"/></svg>')}`;

/** 편집 미리 보기용. 모양 검사 없이 그리고, 비었거나 틀린 칸은 자리 글로 채운다 */
export function previewEvent(j: EventJson): SiteEvent {
  const date = (s: string | undefined, fallback = new Date()) => {
    const t = s ? new Date(s) : null;
    return t && !Number.isNaN(t.getTime()) ? t : fallback;
  };
  const opt = (s: string | undefined) => (s ? date(s) : undefined);
  const startsAt = date(j.startsAt);
  const endsAt = date(j.endsAt, new Date(startsAt.getTime() + 86_400_000));
  return {
    slug: j.slug || "new",
    title: j.title || "제목",
    summary: j.summary || "한 줄 소개",
    audience: j.audience,
    image: { ...j.image, src: j.image.src || PLACEHOLDER, alt: j.image.alt },
    listedFrom: date(j.listedFrom, startsAt),
    startsAt,
    endsAt,
    periodLabel: j.periodLabel || "기간",
    updates: j.updates?.map((u) => ({ from: date(u.from), text: u.text })),
    blocks: j.blocks.map((b) => ({ heading: b.heading || "묶음 제목", lines: b.lines })),
    actions: j.actions.map((a) => ({ href: a.href || "#", label: a.label || "버튼", primary: a.primary, until: opt(a.until) })),
    reward: j.reward && {
      ...j.reward,
      label: j.reward.label || "혜택",
      expiresAt: date(j.reward.expiresAt),
      opensAt: date(j.reward.opensAt),
      closesAt: date(j.reward.closesAt),
      done: { ...j.reward.done, action: { ...j.reward.done.action, until: opt(j.reward.done.action.until) } },
    },
    contest: undefined,
  };
}

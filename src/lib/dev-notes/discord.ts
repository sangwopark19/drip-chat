import "server-only";
import { and, eq, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { devNotes, type DevNoteItem } from "@/db/schema";
import { DEV_NOTE_KIND_LABEL, DEV_NOTE_KINDS, requestedCount } from "./shared";

/*
 * 개발자 노트를 아른 디스코드 '개발자-노트' 포럼에 올린다.
 * - 포럼 채널에서 만든 웹후크 주소를 DISCORD_DEV_NOTES_WEBHOOK_URL에 넣는다(비밀값, 없으면 올리지 않는다).
 * - 노트가 처음 공개 상태로 저장될 때 한 번만 올린다(discord_posted_at). 공개 뒤 고친 내용은 디스코드에 따라가지 않는다.
 * - 웹후크 주소에는 토큰이 들어 있어 로그에 남기지 않는다.
 */

/** 디스코드 메시지 본문 상한(글자) */
const CONTENT_MAX = 2000;
/** 포럼 글 제목 상한(글자) */
const THREAD_NAME_MAX = 100;
const SEND_TIMEOUT_MS = 8_000;

type NoteForPost = { title: string; summary: string; items: DevNoteItem[]; publishedAt: Date };

export type DiscordPost = { thread_name: string; content: string; allowed_mentions: { parse: [] } };

/** 노트 글이 디스코드 서식(굵게·기울임·취소선·코드·스포일러·인용·제목)으로 바뀌지 않게 막는다. */
export function escapeDiscord(text: string) {
  return text.replace(/([\\*_~`|])/g, "\\$1").replace(/^([>#])/gm, "\\$1");
}

const kstDate = (at: Date) => {
  const d = new Date(at.getTime() + 9 * 3_600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** 웹후크로 보낼 포럼 글. 본문이 2,000자를 넘으면 뒤쪽 줄부터 빼고 웹에서 보라고 적는다. */
export function devNotePost(note: NoteForPost, siteUrl: string): DiscordPost {
  const requested = requestedCount(note.items);
  const head = [escapeDiscord(note.summary), requested ? `(의견 ${requested}건 반영)` : ""].filter(Boolean).join(" ");
  const footer = [
    requested ? "의견 보내 주신 분들 고마워요. 궁금한 점은 이 글에 댓글로 남겨 주세요." : "궁금한 점은 이 글에 댓글로 남겨 주세요.",
    `지난 노트 전체: ${new URL("/dev-notes", siteUrl).toString()}`,
  ].join("\n");

  const ordered = DEV_NOTE_KINDS.flatMap((kind) => note.items.filter((i) => i.kind === kind));
  const build = (shown: number) => {
    const kept = ordered.slice(0, shown);
    const sections = DEV_NOTE_KINDS.map((kind) => {
      const lines = kept.filter((i) => i.kind === kind).map((i) => `- ${escapeDiscord(i.text)}`);
      return lines.length ? [`**${DEV_NOTE_KIND_LABEL[kind]}**`, ...lines].join("\n") : "";
    }).filter(Boolean);
    const omitted = ordered.length - shown;
    const more = omitted ? `그 밖의 변경 ${omitted}줄은 아른 개발자 노트에서 볼 수 있어요.` : "";
    return [head, ...sections, more, footer].filter(Boolean).join("\n\n");
  };

  let shown = ordered.length;
  let content = build(shown);
  while (content.length > CONTENT_MAX && shown > 0) content = build(--shown);
  return {
    thread_name: clip(`${kstDate(note.publishedAt)} 개발자 노트 — ${note.title}`, THREAD_NAME_MAX),
    content: clip(content, CONTENT_MAX),
    allowed_mentions: { parse: [] },
  };
}

/**
 * - posted: 이번에 올림
 * - skipped: 올릴 노트가 아님(비공개·이미 올림·없음)
 * - unconfigured: 올릴 노트인데 웹후크 주소가 없음(올렸다고 표시하지 않아, 주소를 넣은 뒤 다시 저장하면 올라감)
 * - failed: 디스코드가 받지 않음(표시를 되돌려 다시 저장하면 다시 시도함)
 */
export type DiscordPostResult = "posted" | "skipped" | "unconfigured" | "failed";

type AnnounceOptions = { webhookUrl?: string; siteUrl?: string; send?: typeof fetch; now?: Date };

/** 공개된 노트를 디스코드에 처음 한 번 올린다. 실패해도 노트 저장은 그대로 두고 결과만 돌려준다. */
export async function announceDevNote(id: string, opts: AnnounceOptions = {}): Promise<DiscordPostResult> {
  const now = opts.now ?? new Date();
  const webhookUrl = (opts.webhookUrl ?? process.env.DISCORD_DEV_NOTES_WEBHOOK_URL ?? "").trim();
  const siteUrl = opts.siteUrl ?? process.env.BETTER_AUTH_URL ?? "https://areun.ai";
  const send = opts.send ?? fetch;
  const due = and(eq(devNotes.id, id), isNull(devNotes.discordPostedAt), eq(devNotes.published, true), lte(devNotes.publishedAt, now));

  try {
    if (!webhookUrl) {
      const [row] = await db.select({ id: devNotes.id }).from(devNotes).where(due).limit(1);
      return row ? "unconfigured" : "skipped";
    }
    // 먼저 올렸다고 표시해 같은 노트를 동시에 저장해도 한 번만 올린다.
    const [note] = await db
      .update(devNotes)
      .set({ discordPostedAt: now })
      .where(due)
      .returning({ title: devNotes.title, summary: devNotes.summary, items: devNotes.items, publishedAt: devNotes.publishedAt });
    if (!note) return "skipped";

    try {
      const url = new URL(webhookUrl);
      url.searchParams.set("wait", "true");
      const res = await send(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(devNotePost(note, siteUrl)),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`디스코드 응답 ${res.status}`);
      return "posted";
    } catch (err) {
      await db.update(devNotes).set({ discordPostedAt: null }).where(and(eq(devNotes.id, id), eq(devNotes.discordPostedAt, now)));
      throw err;
    }
  } catch (err) {
    console.error("[dev-notes] 디스코드에 올리지 못했어요", id, err instanceof Error ? err.message : err);
    return "failed";
  }
}

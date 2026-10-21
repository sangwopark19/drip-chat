import type { MessageMeta } from "@/db/schema";
import { fixJosaAfter } from "@/lib/josa";

/*
 * 캐릭터 응답 형식 (서버·클라이언트 공용)
 *
 *   <status date="10월 14일 저녁" location="학교 옥상" emotion="웃음"/>
 *   *노을이 번지는 옥상 난간에 기대어 선다.* "왔네?"
 *
 * 첫 줄의 status 태그는 상단 상태바·감정 이미지에 쓰고 본문에서는 숨긴다.
 * 캐릭터가 사진을 보여 주는 장면이면 photo="사진 내용" 속성이 붙고, 답변에 '사진 보기' 버튼이 뜬다.
 */

const STATUS_RE = /^\s*<status\b([^>]*?)\/?>[ \t]*\r?\n?/i;
const ATTR_RE = /(\w+)\s*=\s*"([^"]*)"/g;
const THINK_RE = /<think>[\s\S]*?(<\/think>|$)/gi;
/**
 * 본문 사이 이미지 자리. 성인 장면 모드에서 대화 모델이 그림으로 보여 줄 순간 바로 뒤에 한 줄로 넣는다.
 *   <image scene="그 순간의 장면 묘사(영어)"/>
 * 본문에서는 빼고 위치(at)만 남겨, 그 자리에 장면 이미지를 그린다. 여러 개면 첫 번째만 쓴다.
 */
const IMAGE_TAG_RE = /[ \t]*<image\b([^>]*?)\/?>(?:[ \t]*<\/image>)?[ \t]*\r?\n?/gi;
const SCENE_ATTR_RE = /scene\s*=\s*"([^"]*)"/i;

export type InlineImage = { scene: string; at: number };

export function parseAssistantText(raw: string): { meta: MessageMeta; body: string; image?: InlineImage } {
  const text = raw.replace(THINK_RE, "");
  const match = text.match(STATUS_RE);
  if (match) {
    const meta: MessageMeta = {};
    for (const [, key, value] of match[1].matchAll(ATTR_RE)) {
      if (key === "date" || key === "location" || key === "emotion" || key === "photo") meta[key] = value.trim();
    }
    return { meta, ...extractInlineImage(text.slice(match[0].length).trimStart()) };
  }
  // 스트리밍 중 아직 닫히지 않은 status 태그는 본문에 노출하지 않는다.
  const trimmed = text.trimStart();
  if (/^<s(t(a(t(u(s)?)?)?)?)?/i.test(trimmed) && !trimmed.includes(">")) return { meta: {}, body: "" };
  return { meta: {}, ...extractInlineImage(text) };
}

function extractInlineImage(text: string): { body: string; image?: InlineImage } {
  let image: InlineImage | undefined;
  let body = "";
  let last = 0;
  for (const m of text.matchAll(IMAGE_TAG_RE)) {
    body += text.slice(last, m.index);
    image ??= { scene: SCENE_ATTR_RE.exec(m[1])?.[1]?.trim() ?? "", at: body.length };
    last = (m.index ?? 0) + m[0].length;
  }
  body += text.slice(last);
  // 스트리밍 중 아직 닫히지 않은 이미지 태그는 본문에 노출하지 않는다.
  return { body: body.replace(/<i(m(a(g(e\b[^>]*)?)?)?)?$/i, ""), image };
}

/** 원문 맨 앞의 status 태그 줄 (답변을 고칠 때 그대로 다시 붙인다) */
export function statusLineOf(raw: string) {
  return raw.replace(THINK_RE, "").match(STATUS_RE)?.[0] ?? "";
}

/** 응답 첫 줄에 쓰는 status 태그. 값의 큰따옴표는 태그를 깨뜨리지 않게 작은따옴표로 바꾼다. */
export function statusTag(meta: MessageMeta) {
  const attr = (v?: string) => (v ?? "").replaceAll('"', "'").trim();
  const photo = attr(meta.photo) ? ` photo="${attr(meta.photo)}"` : "";
  return `<status date="${attr(meta.date)}" location="${attr(meta.location)}" emotion="${attr(meta.emotion)}"${photo}/>`;
}

export type Segment = { kind: "narration" | "dialogue" | "text"; text: string };

/** *지문* 과 "대사" 를 구분해 렌더링용 조각으로 나눈다. */
export function splitSegments(body: string): Segment[] {
  const segments: Segment[] = [];
  const re = /(\*[^*\n]+\*?)|("[^"\n]*"?|“[^”\n]*”?)/g;
  let last = 0;
  for (const m of body.matchAll(re)) {
    const index = m.index ?? 0;
    if (index > last) segments.push({ kind: "text", text: body.slice(last, index) });
    if (m[1]) segments.push({ kind: "narration", text: m[1].replace(/^\*|\*$/g, "") });
    else segments.push({ kind: "dialogue", text: m[2] });
    last = index + m[0].length;
  }
  if (last < body.length) segments.push({ kind: "text", text: body.slice(last) });
  return segments;
}

/**
 * 채팅 단축어. 메시지 맨 앞에 쓰면 이번 답변에만 특별 지시를 더한다.
 * 한 메시지에 하나만 쓸 수 있다.
 */
export const SHORTCUTS = [
  {
    command: "/반복금지",
    label: "반복 금지",
    description: "같은 대사·전개를 되풀이하지 않게 해요",
    instruction: "직전 답변들과 같은 표현·대사·전개를 반복하지 말고, 새로운 방식으로 이야기를 진행하라.",
  },
  {
    command: "/시간경과",
    label: "시간 경과",
    description: "며칠 뒤 시점으로 건너뛰어 이야기를 이어가요",
    instruction: "이야기 속 시간을 며칠 뒤로 자연스럽게 건너뛰고, 그사이 있었던 일을 짧게 정리한 뒤 새 장면을 시작하라.",
  },
  {
    command: "/새로운사건",
    label: "새로운 사건",
    description: "세계관에 맞는 새로운 사건을 일으켜요",
    instruction: "세계관과 지금까지의 흐름에 어울리는 새로운 사건을 일으켜 이야기에 긴장감을 더하라.",
  },
  {
    command: "/NPC생성",
    label: "NPC 생성",
    description: "세계관에 어울리는 조연 3명을 등장시켜요",
    instruction: "세계관에 어울리는 조연 3명을 만들어 이름·외모·성격을 짧게 소개하고 지금 장면에 등장시켜라.",
  },
] as const;

export type Shortcut = (typeof SHORTCUTS)[number];

/** 메시지 앞의 단축어를 찾는다. 단축어가 여러 개면 multiple=true */
export function parseShortcut(text: string): { shortcut: Shortcut | null; rest: string; multiple: boolean } {
  const trimmed = text.trimStart();
  const used = SHORTCUTS.filter((s) => trimmed.includes(s.command));
  const shortcut = SHORTCUTS.find((s) => trimmed.startsWith(s.command)) ?? null;
  return {
    shortcut,
    rest: shortcut ? trimmed.slice(shortcut.command.length).trim() : text,
    multiple: used.length > 1,
  };
}

/** 표지 이미지 라벨. 표지에는 제목 글자가 들어가므로 감정 라벨 후보·감정 이미지에서 뺀다. */
export const COVER_LABEL = "표지";

/** 마지막 글자의 받침을 뗀다. 화난·화남, 놀란·놀람처럼 활용형만 다른 감정을 같게 본다. */
function dropFinalConsonant(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return word;
  return word.slice(0, -1) + String.fromCharCode(0xac00 + code - (code % 28));
}

/**
 * 감정 라벨에 맞는 캐릭터 이미지. 표지를 뺀 이미지가 1장뿐이면 쓰지 않는다.
 * 모델이 목록 밖의 표현을 쓰기도 하므로 정확히 같은 라벨 → 첫 단어가 같은 라벨 →
 * 첫 단어와 받침만 다른 라벨 → 감정 안에 든 가장 긴 라벨 → 감정을 품은 라벨 순으로 찾는다.
 * 부분 일치는 두 글자 이상만 본다 (평화 → 화 같은 오인 방지).
 */
export function findEmotionImage<T extends { emotion: string }>(images: T[], emotion?: string): T | undefined {
  const candidates = images
    .map((image) => ({ image, label: image.emotion.trim().toLowerCase() }))
    .filter((c) => c.label && c.label !== COVER_LABEL);
  if (!emotion || candidates.length < 2) return undefined;
  const key = emotion.trim().toLowerCase();
  if (!key) return undefined;
  const head = key.split(/[-_ ,·/]/)[0];
  const found =
    candidates.find((c) => c.label === key) ??
    candidates.find((c) => c.label === head) ??
    (head.length >= 2 ? candidates.find((c) => dropFinalConsonant(c.label) === dropFinalConsonant(head)) : undefined) ??
    candidates.filter((c) => c.label.length >= 2 && key.includes(c.label)).sort((a, b) => b.label.length - a.label.length)[0] ??
    (key.length >= 2 ? candidates.find((c) => c.label.includes(key)) : undefined);
  return found?.image;
}

/** 음성 듣기용 텍스트: 큰따옴표 안 대사만 모은다. 대사가 없으면 지문 기호를 뺀 본문 */
export function extractDialogue(body: string) {
  const lines = [...body.matchAll(/"([^"\n]+)"|“([^”\n]+)”/g)].map((m) => (m[1] ?? m[2] ?? "").trim()).filter(Boolean);
  if (lines.length) return lines.join("\n");
  return body.replaceAll("*", "").replace(/[ \t]+/g, " ").trim();
}

/**
 * {{user}}, {{char}} 치환. 바로 뒤에 붙은 조사는 이름 받침에 맞춘다.
 *   "{{user}}가 들어선다" → "민준이 들어선다" / "지우가 들어선다", "{{user}}(이)랑" → "민준이랑" / "지우랑"
 */
export function fillPlaceholders(text: string, names: { user: string; char: string }) {
  // split의 홀수 칸은 자리표시 이름(user·char), 짝수 칸은 그 사이 글이다.
  const parts = text.split(/\{\{\s*(user|char)\s*\}\}/i);
  let filled = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i].toLowerCase() === "user" ? names.user : names.char;
    filled += name + fixJosaAfter(name, parts[i + 1]);
  }
  return filled;
}

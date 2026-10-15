import type { MessageMeta } from "@/db/schema";

/*
 * 캐릭터 응답 형식 (서버·클라이언트 공용)
 *
 *   <status date="10월 14일 저녁" location="학교 옥상" emotion="웃음"/>
 *   *노을이 번지는 옥상 난간에 기대어 선다.* "왔네?"
 *
 * 첫 줄의 status 태그는 상단 상태바·감정 이미지에 쓰고 본문에서는 숨긴다.
 */

const STATUS_RE = /^\s*<status\b([^>]*?)\/?>[ \t]*\r?\n?/i;
const ATTR_RE = /(\w+)\s*=\s*"([^"]*)"/g;
const THINK_RE = /<think>[\s\S]*?(<\/think>|$)/gi;

export function parseAssistantText(raw: string): { meta: MessageMeta; body: string } {
  const text = raw.replace(THINK_RE, "");
  const match = text.match(STATUS_RE);
  if (match) {
    const meta: MessageMeta = {};
    for (const [, key, value] of match[1].matchAll(ATTR_RE)) {
      if (key === "date" || key === "location" || key === "emotion") meta[key] = value.trim();
    }
    return { meta, body: text.slice(match[0].length).trimStart() };
  }
  // 스트리밍 중 아직 닫히지 않은 status 태그는 본문에 노출하지 않는다.
  const trimmed = text.trimStart();
  if (/^<s(t(a(t(u(s)?)?)?)?)?/i.test(trimmed) && !trimmed.includes(">")) return { meta: {}, body: "" };
  return { meta: {}, body: text };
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

/** {{user}}, {{char}} 치환 */
export function fillPlaceholders(text: string, names: { user: string; char: string }) {
  return text.replaceAll(/\{\{\s*user\s*\}\}/gi, names.user).replaceAll(/\{\{\s*char\s*\}\}/gi, names.char);
}

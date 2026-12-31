import type { CastMember, MessageMeta } from "@/db/schema";
import { canonicalCastNames, castAttr, splitCastAttr, stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { documentText, type ReplyLayout } from "@/lib/reply-layout";
import { NO_BODY_IMAGES, plainText, type BodyImages } from "@/lib/chat-markdown";
import { fixJosaAfter, fixReaderWordAfter } from "@/lib/josa";
import { READER_WORD } from "@/lib/reader-word";
import { stripStatusWindow } from "@/lib/status-window";

/*
 * 캐릭터 응답 형식 (서버·클라이언트 공용)
 *
 *   <status date="10월 14일 저녁" location="학교 옥상" emotion="웃음"/>
 *   *노을이 번지는 옥상 난간에 기대어 선다.* "왔네?"
 *
 * 첫 줄의 status 태그는 상단 상태바·감정 이미지에 쓰고 본문에서는 숨긴다.
 * 캐릭터가 사진을 보여 주는 장면이면 photo="사진 내용" 속성이 붙고, 답변에 '사진 보기' 버튼이 뜬다.
 * 인물 카드가 있는 작품은 cast="민재,서윤"(지금 장면에 있는 인물)이 붙는다. 모든 채팅 대사 앞에 @이름@ 화자 표시가 올 수 있다(lib/cast-format.ts).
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

export type AssistantTextOptions = {
  /**
   * 작품의 인물 카드. 넘기면 태그의 cast 값을 명단의 공식 이름으로 맞추고 명단에 없는 이름은 버린다(저장용).
   * 빈 목록이면(인물 카드가 없는 작품) cast를 읽지 않아 저장되는 meta가 지금과 같다. 넘기지 않으면 모델이 쓴 이름 그대로 읽는다.
   */
  cast?: readonly Pick<CastMember, "name" | "aliases">[] | null;
  /** 이 작품이 고정 상태창을 켰는가 (activeStatusWindow). 켰을 때만 답변 끝의 <hud …/> 태그를 본문에서 뺀다 */
  statusWindow?: boolean;
  /** 차감 정산용: 다 쓴 상태창 태그만 뺀다. 쓰는 중이거나 형식이 깨진 태그 줄은 본문으로 센다 */
  completeTagsOnly?: boolean;
  /**
   * 화면용: 넘기면 모델이 본문·날짜·장소에 그대로 쓴 {{user}}·{{char}}를 이름으로 바꿔 보여 준다 (저장된 원문은 그대로).
   * 프롬프트는 이미 이름을 채워 보내므로 드물지만, 대화 예시를 흉내 내다 자리표시를 그대로 쓰는 모델이 있다.
   */
  names?: { user: string; char: string };
};

/** 답변 원문을 상태(meta)·본문으로 나눈다. 고정 상태창 태그를 (켠 작품만) 먼저 걷어낸 뒤 상태 태그의 cast를 읽는다. */
export function parseAssistantText(raw: string, options: AssistantTextOptions = {}): { meta: MessageMeta; body: string; image?: InlineImage } {
  const parsed = splitAssistantText(raw, options);
  const names = options.names;
  if (!names) return parsed;
  const fill = (t: string) => fillPlaceholders(t, names);
  const meta: MessageMeta = { ...parsed.meta };
  if (meta.date) meta.date = fill(meta.date);
  if (meta.location) meta.location = fill(meta.location);
  if (!parsed.image) return { meta, body: fill(parsed.body) };
  // 본문 속 그림 자리(at)는 글자 위치라, 그 앞뒤를 따로 채워 위치를 다시 잰다.
  const head = fill(parsed.body.slice(0, parsed.image.at));
  return { meta, body: head + fill(parsed.body.slice(parsed.image.at)), image: { ...parsed.image, at: head.length } };
}

function splitAssistantText(raw: string, options: AssistantTextOptions): { meta: MessageMeta; body: string; image?: InlineImage } {
  // 상태창을 켠 작품이면 답변 끝의 고정 상태창 태그(<hud …/>, lib/status-window.ts)를 본문에서 뺀다. 값은 화면이 원문에서 따로 읽는다.
  // 상태창이 없는 작품은 같은 모양의 글(제작자 프롬프트가 쓰게 한 <HUD HP=30> 등)도 본문 그대로 둔다.
  const unthought = raw.replace(THINK_RE, "");
  const text = options.statusWindow ? stripStatusWindow(unthought, { completeOnly: options.completeTagsOnly }).text : unthought;
  const match = text.match(STATUS_RE);
  if (match) {
    const meta: MessageMeta = {};
    for (const [, key, value] of match[1].matchAll(ATTR_RE)) {
      if (key === "date" || key === "location" || key === "emotion" || key === "photo") meta[key] = value.trim();
      else if (key === "cast") {
        const names = splitCastAttr(value);
        if (!options.cast) meta.cast = names;
        else if (options.cast.length) meta.cast = canonicalCastNames(names, options.cast);
      }
    }
    return { meta, ...extractInlineImage(text.slice(match[0].length).trimStart()) };
  }
  // 스트리밍 중 아직 닫히지 않은 status 태그는 본문에 노출하지 않는다.
  const trimmed = text.trimStart();
  if (/^<s(t(a(t(u(s)?)?)?)?)?/i.test(trimmed) && !trimmed.includes(">")) return { meta: {}, body: "" };
  return { meta: {}, ...extractInlineImage(text) };
}

/**
 * 답변 본문 글자 수 (공백 포함). 차감 내역과 끊긴 답변 환불(1,000자) 판단이 쓰는 값으로, 이용자가 화면에서 셀 수 있는 글만 센다.
 * 상태 태그·생각·장면 이미지 자리를 빼고, 본문은 화면과 같은 규칙(plainText)으로 읽어 줄 어디에 있든 이미지(img:코드·![](주소))와
 * 마크다운 기호·링크 주소는 세지 않는다. images는 화면이 쓰는 본문 이미지 설정이다.
 * statusWindow: 상태창을 켠 작품이면 다 쓴 상태창 태그를 뺀다 (형식이 깨진 태그 줄은 본문으로 센다).
 * speakerMarkers: 대사 앞 화자 표시(@이름@)도 세지 않는다 (화면이 이름표로 바꿔 보여 주는 표시다).
 * speakerRoster: 그 작품의 화자 명단(인물 카드·캐릭터 본인). 화면과 같은 규칙으로 표시를 읽는다.
 * 셋째 인자는 상태창 여부(boolean)만 넘겨도 되고, 함께 넘길 때는 객체로 넘긴다.
 */
export function bodyChars(
  raw: string,
  images?: BodyImages,
  options: boolean | { layout?: ReplyLayout; statusWindow?: boolean; speakerMarkers?: boolean; speakerRoster?: SpeakerRoster | null } = false,
) {
  const { statusWindow = false, speakerMarkers = false, speakerRoster } = typeof options === "boolean" ? { statusWindow: options } : options;
  const { body } = parseAssistantText(raw, { statusWindow, completeTagsOnly: true });
  if (typeof options !== "boolean" && options.layout && options.layout.format !== "chat") {
    return [...documentText(options.layout, body, images ?? NO_BODY_IMAGES)].length;
  }
  return [...plainText(speakerMarkers ? stripSpeakerMarkers(body, speakerRoster) : body, images)].length;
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

/**
 * 응답 첫 줄에 쓰는 status 태그. 값의 큰따옴표는 태그를 깨뜨리지 않게 작은따옴표로 바꾼다.
 * cast는 meta.cast가 있을 때만(인물 카드가 있는 작품) 붙인다. 장면에 아무도 없으면 cast=""다.
 */
export function statusTag(meta: MessageMeta) {
  const attr = (v?: string) => (v ?? "").replaceAll('"', "'").trim();
  const cast = meta.cast ? ` cast="${castAttr(meta.cast)}"` : "";
  const photo = attr(meta.photo) ? ` photo="${attr(meta.photo)}"` : "";
  return `<status date="${attr(meta.date)}" location="${attr(meta.location)}" emotion="${attr(meta.emotion)}"${cast}${photo}/>`;
}

/**
 * 채팅 단축어. 입력창에 "/"를 치면 목록이 뜨고, 메시지 맨 앞에 붙여 보내면 그 답변에만 특별 지시를 더한다.
 * 한 메시지에 하나만 쓸 수 있다. 명령은 메시지 본문에 그대로 저장해(스키마 변경 없음) 다시 생성해도 같은 지시가 들어간다.
 * instruction의 {{char}}·{{user}}는 턴 문맥을 만들 때 이름으로 바꾼다(applyShortcut·buildTurnContext).
 */
export const SHORTCUTS = [
  {
    command: "/반복금지",
    label: "반복 금지",
    description: "맴도는 말과 장면을 끊고, 캐릭터가 먼저 움직여요",
    instruction:
      "최근 답변들에 나온 표현·대사·행동 묘사와 장면 전개를 되풀이하지 않는다. {{char}}는 {{user}}의 반응만 기다리지 말고 먼저 말을 걸거나 행동하거나 결정을 내려, 이야기를 한 걸음 앞으로 옮긴다.",
  },
  {
    command: "/시간경과",
    label: "시간 경과",
    description: "며칠을 건너뛰고, 그동안의 일을 짧게 정리해요",
    instruction:
      "이야기 속 시간을 며칠 뒤로 건너뛴다. 본문 첫머리에 그사이 있었던 일을 {{char}} 쪽 변화와 주변 상황 위주로 두세 문장 정리한 뒤, 바뀐 날짜와 장소에서 새 장면을 연다. 상태 태그의 date·location도 바뀐 시점과 장소로 쓴다.",
  },
  {
    command: "/새로운사건",
    label: "새로운 사건",
    description: "둘 사이를 흔드는 뜻밖의 일이 벌어져요",
    instruction:
      "세계관과 지금까지의 흐름에 어울리는 새로운 사건을 지금 장면에서 일으킨다. 뜻밖의 방문·소식·사고·오해처럼 {{char}}와 {{user}}의 관계나 처지를 흔드는 일로 고르고, {{char}}가 그 일에 반응하는 모습까지 쓴다.",
  },
  {
    command: "/NPC생성",
    label: "NPC 생성",
    description: "이야기에 끼어들 새 인물 셋을 들여요",
    instruction:
      "세계관에 어울리는 새 조연 3명을 만들어 지금 장면에 등장시킨다. 세 사람은 이름·외모·성격과 {{char}} 또는 {{user}}와의 관계가 서로 겹치지 않게 하고, 목록이 아니라 본문 속 등장과 대사로 한 명씩 소개한다. 본문에 'NPC'·'조연' 같은 말은 쓰지 않고, 이야기의 중심은 {{char}}와 {{user}}에 둔다.",
  },
] as const;

export type Shortcut = (typeof SHORTCUTS)[number];

/**
 * 단축어 명령 패턴. 라벨의 띄어쓰기는 있어도 없어도 되고(/시간 경과 = /시간경과) 대소문자는 가리지 않는다(/npc생성).
 * 명령 뒤에는 공백이나 끝이 와야 한다(/시간경과했다는 단축어가 아니다).
 */
const SHORTCUT_PATTERNS = SHORTCUTS.map((shortcut) => {
  const name = `/${shortcut.label.split(" ").join("\\s*")}(?=\\s|$)`;
  return { shortcut, head: new RegExp(`^${name}`, "i"), anywhere: new RegExp(`(?:^|\\s)${name}`, "i") };
});

/** 메시지 안에 든 기본 단축어 종류 수 (제작자 단축어와 합쳐 한 메시지에 하나만 쓸 수 있다, lib/chat-commands.ts) */
export function countShortcuts(text: string) {
  const trimmed = text.trimStart();
  return SHORTCUT_PATTERNS.filter((p) => p.anywhere.test(trimmed)).length;
}

/** 메시지 앞의 단축어를 찾는다. 메시지 안에 단축어가 여러 개면 multiple=true */
export function parseShortcut(text: string): { shortcut: Shortcut | null; rest: string; multiple: boolean } {
  const trimmed = text.trimStart();
  const multiple = countShortcuts(trimmed) > 1;
  for (const { shortcut, head } of SHORTCUT_PATTERNS) {
    const match = trimmed.match(head);
    if (match) return { shortcut, rest: trimmed.slice(match[0].length).trim(), multiple };
  }
  return { shortcut: null, rest: text, multiple };
}

/** 모델·요약·미리보기에 쓰는 사용자 메시지: 단축어 명령을 빼고, 단축어만 보냈으면 "(시간 경과)"처럼 이름만 남긴다 */
export function withoutShortcut(text: string) {
  const { shortcut, rest } = parseShortcut(text);
  return shortcut ? rest || `(${shortcut.label})` : text;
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

/**
 * 답변 옆 캐릭터 얼굴: 감정에 맞는 이미지, 없으면 대표 이미지(첫 장). 실제 채팅과 채팅 테스트가 같은 규칙을 쓴다.
 * images는 이 화면에 보여 줄 수 있는 이미지만 넘긴다 (잠긴 비공개 에셋은 빼고).
 */
export function emotionFace<T extends { emotion: string }>(images: T[], emotion?: string): T | undefined {
  return findEmotionImage(images, emotion) ?? images[0];
}

/** 음성 듣기용 텍스트: 큰따옴표 안 대사만 모은다. 대사가 없으면 마크다운 기호·이미지를 뺀 본문 */
export function extractDialogue(body: string) {
  const lines = [...body.matchAll(/"([^"\n]+)"|“([^”\n]+)”/g)].map((m) => (m[1] ?? m[2] ?? "").replaceAll("*", "").trim()).filter(Boolean);
  if (lines.length) return lines.join("\n");
  return plainText(body).replace(/[ \t]+/g, " ").trim();
}

/**
 * {{user}}, {{char}} 치환. 바로 뒤에 붙은 조사는 이름 받침에 맞춘다.
 *   "{{user}}가 들어선다" → "민준이 들어선다" / "지우가 들어선다", "{{user}}(이)랑" → "민준이랑" / "지우랑"
 * 독자를 이름 없이 '당신'으로 부를 때는 '당신님'·'당신 씨'·'당신아'가 되지 않게 높임말과 부르는 말도 뗀다.
 */
export function fillPlaceholders(text: string, names: { user: string; char: string }) {
  // split의 홀수 칸은 자리표시 이름(user·char), 짝수 칸은 그 사이 글이다.
  const parts = text.split(/\{\{\s*(user|char)\s*\}\}/i);
  let filled = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const reader = parts[i].toLowerCase() === "user";
    const name = reader ? names.user : names.char;
    filled += name + (reader && name === READER_WORD ? fixReaderWordAfter : fixJosaAfter)(name, parts[i + 1]);
  }
  return filled;
}

/** 제작자가 쓴 이용자 표식은 실명과 구분해 둔다. 일반 본문에 쓴 이름 자리는 평소처럼 채운다. */
export function fillOpening(text: string, names: { user: string; char: string }) {
  return fillPlaceholders(text.replace(/@\{\{\s*user\s*\}\}@/gi, "@이용자@"), names);
}

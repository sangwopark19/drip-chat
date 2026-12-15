import { compileCommand, templateValues, type CommandTemplate } from "./command-template";
import { collectImages, markdownText, parseMarkdown, shownAssetIds, type BodyImages } from "@/lib/chat-markdown";

export const REPLY_FORMATS = ["chat", "document", "board", "messenger", "custom"] as const;
export type ReplyFormat = (typeof REPLY_FORMATS)[number];
export const FORMAT_LABEL = { chat: "일반 대화", document: "문서", board: "게시판", messenger: "메신저", custom: "맞춤 HTML" } as const;

export function commandFormat(value: unknown): ReplyFormat {
  return REPLY_FORMATS.find((key) => key === value) ?? "chat";
}

export const FORMAT_INSTRUCTION = {
  chat: "",
  custom: "제작자가 저장한 양식에 넣을 내용만 특별 지시대로 쓴다. HTML은 쓰지 않는다.",
  document: "일기나 문서 본문만 마크다운으로 작성한다.",
  board: "게시판 글이나 SNS 게시물로 작성한다. 첫 줄은 '# 제목', 다음은 본문, '## 댓글' 줄 다음에 '이름: 내용'을 댓글마다 한 줄씩 쓴다.",
  messenger: "메신저 기록으로 작성한다. 모든 줄을 '보낸 사람: 내용'으로 쓰고 한 줄에 한 메시지만 넣는다.",
};

// 형식과 중단 여부는 생성 당시 후보에 고정한다. 문자열이 같은 후보도 인덱스로 구별한다.
export type ReplyLayout = { format: ReplyFormat; template?: CommandTemplate; incomplete?: boolean };

export function commandLayout(command?: { format?: ReplyFormat; template?: string }): ReplyLayout {
  const format = commandFormat(command?.format);
  if (format !== "custom") return { format };
  const { template } = compileCommand(command?.template ?? "");
  return template ? { format, template } : { format: "document" };
}

export type ReplyLayouts = { selected: number; items: ReplyLayout[] };

export function appendLayout(before: ReplyLayouts | undefined, count: number, layout: ReplyLayout): ReplyLayouts {
  const items = Array.from({ length: count }, (_, i): ReplyLayout => before?.items[i] ?? { format: "chat" });
  return { selected: count, items: [...items, layout] };
}

export function selectedLayout(layouts?: ReplyLayouts): ReplyLayout {
  return layouts?.items[layouts.selected] ?? { format: "chat" };
}

export function selectLayout(layouts: ReplyLayouts | undefined, count: number, selected: number): ReplyLayouts {
  return { selected, items: layouts?.items ?? Array.from({ length: count }, () => ({ format: "chat" })) };
}

export function layoutIndex(layouts: ReplyLayouts | undefined, variants: string[], text: string) {
  return layouts && variants[layouts.selected] === text ? layouts.selected : variants.lastIndexOf(text);
}

/** 양식이 맞지 않아도 원문은 자르지 않는다. 표·코드·인용은 블록 단위로 보존한다. */
export function documentParts(layout: ReplyLayout, body: string, images: BodyImages) {
  const options = { images, document: true };
  const state = { images: 0 };
  const parse = (s: string) => parseMarkdown(s, options, state);
  if (!layout.incomplete && layout.format === "custom" && layout.template) {
    const values = templateValues(layout.template, body);
    if (values) {
      return {
        format: "custom" as const, template: layout.template, title: values.title,
        post: parse(values.post), rows: values.rows.map(({ name, content }) => ({ name, blocks: parse(content) })),
      };
    }
  }
  if (!layout.incomplete && layout.format === "messenger") {
    const rows = body.split(/\r?\n/).filter((s) => s.trim()).map((line) => /^([^:：|>`]{1,40})[:：]\s*(\S.*)$/.exec(line));
    if (rows.length && rows.every((r) => r && r[1].trim())) {
      return { format: "messenger" as const, rows: rows.map((r) => ({ name: r![1], blocks: parse(r![2]) })) };
    }
  }
  if (!layout.incomplete && layout.format === "board") {
    const lines = body.split(/\r?\n/);
    const title = /^#\s+(\S.*)$/.exec(lines[0]);
    let fence = 0;
    const split = lines.findIndex((line) => {
      const ticks = /^ {0,3}(`{3,})/.exec(line)?.[1].length;
      if (ticks && (!fence || ticks >= fence)) fence = fence ? 0 : ticks;
      return !fence && /^##\s+댓글\s*$/.test(line);
    });
    const post = lines.slice(1, split).join("\n");
    const comments = lines.slice(split + 1).join("\n");
    if (title && split > 1 && post.trim() && comments.trim()) {
      return { format: "board" as const, title: title[1], post: parse(post), comments: parse(comments) };
    }
  }
  return { format: "document" as const, blocks: parse(body) };
}

/** 게시판 제목과 메신저 발신자는 글자로만 표시한다. 본문과 댓글은 같은 이미지 한도를 나눠 쓴다. */
export function displayedReplyAssets(layout: ReplyLayout, body: string, images: BodyImages, emotionId?: string) {
  if (layout.format === "chat") return new Set([emotionId, ...shownAssetIds(body, images)]);
  const parts = documentParts(layout, body, images);
  const blocks = parts.format === "custom" ? [...parts.post, ...parts.rows.flatMap(row => row.blocks)]
    : parts.format === "board" ? [...parts.post, ...parts.comments]
    : parts.format === "messenger" ? parts.rows.flatMap(row => row.blocks) : parts.blocks;
  return new Set(collectImages(blocks).flatMap(image => image.assetId ? [image.assetId] : []));
}

/** 화면이 글자로 그리는 제목과 발신자는 그대로 세고, 목록 기호와 장식용 제목은 세지 않는다. */
export function documentText(layout: ReplyLayout, body: string, images: BodyImages) {
  const parts = documentParts(layout, body, images);
  if (parts.format === "custom") return [parts.title, markdownText(parts.post), ...parts.rows.flatMap(row => [row.name, markdownText(row.blocks)])].filter(Boolean).join("\n");
  if (parts.format === "board") return [parts.title, markdownText(parts.post), markdownText(parts.comments)].filter(Boolean).join("\n");
  if (parts.format === "messenger") return parts.rows.flatMap(row => [row.name, markdownText(row.blocks)]).filter(Boolean).join("\n");
  return markdownText(parts.blocks);
}

import type { Character, CharacterImage } from "@/db/schema";
import { imageAssets, markdownText, parseMarkdown, type MdBlock, type ParseState } from "@/lib/chat-markdown";
import { CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { parseStatusTemplate, templateIssueText, templateText, type StatusTemplateNode } from "@/lib/status-template";

export type IntroDesign = NonNullable<Character["introDesign"]>;
export type IntroFormat = "plain" | IntroDesign["format"];
export const INTRO_IMAGES_MAX = 5;
export const INTRO_HTML_MAX = 15_000;
// 실제 이식 자료와 심사 결과를 확인하기 전에는 운영의 새 HTML 저장을 열지 않는다.
export const INTRO_HTML_TRIAL = process.env.NODE_ENV !== "production";
export const introLimit = (format?: IntroFormat) => format === "html" ? INTRO_HTML_MAX : CHARACTER_DESCRIPTION_MAX;
export type IntroContent = { format: "markdown"; blocks: MdBlock[] } | { format: "html"; nodes: StatusTemplateNode[] };

const COLORS = /^(?:#[a-f\d]{3}|#[a-f\d]{6}|[a-z]{3,20}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
const SPACING = /^(?:0|(?:[1-9]|[1-3]\d|4[0-8])px)$/;
const STYLES = new Map([
  ["color", COLORS], ["background-color", COLORS], ["text-align", /^(left|center|right|start|end)$/],
  ["display", /^(block|inline|inline-block|flex)$/], ["flex-direction", /^(row|column)$/],
  ["flex-wrap", /^wrap$/], ["justify-content", /^(center|space-between|space-around|flex-start|flex-end)$/],
  ["align-items", /^(center|stretch|flex-start|flex-end)$/], ["padding", SPACING], ["gap", SPACING],
  ["border-radius", SPACING], ["margin-top", SPACING], ["margin-bottom", SPACING],
]);

/** 상태창 파서의 정리된 트리를 더 좁힌다. 속성은 명시적으로 다시 만들고 표·버튼 등은 글만 남긴다. */
export function introHtml(source: string) {
  const parsed = parseStatusTemplate(source.slice(0, INTRO_HTML_MAX));
  const issues = new Set(parsed.issues.map(i => i.kind === "motion" ? "움직임과 style 태그는 제외해요" : templateIssueText(i)));
  if (/<style\b/i.test(source)) issues.add("움직임과 style 태그는 제외해요");
  const clean = (nodes: StatusTemplateNode[]): StatusTemplateNode[] => nodes.flatMap((node): StatusTemplateNode[] => {
    if (typeof node === "string") return [node];
    const children = clean(node.c ?? []);
    if (!["div", "span", "br", "hr", "b", "strong", "i", "em", "u", "small", "details", "summary", "ul", "ol", "li"].includes(node.t)) {
      issues.add("<" + node.t + "> 태그는 글만 남겨요");
      return children;
    }
    for (const attr of Object.keys(node.a ?? {})) {
      if (attr !== "style" && attr !== "open") issues.add(attr + " 속성은 제외해요");
    }
    const style = node.a?.style?.filter(([key, value]) => {
      if (STYLES.get(key)?.test(value)) return true;
      issues.add(key + " 스타일은 제외해요");
      return false;
    });
    const open = node.t === "details" && node.a?.open;
    return [{ t: node.t, a: { ...(style?.length ? { style } : {}), ...(open ? { open: true } : {}) }, c: children }];
  });
  const nodes = clean(parsed.nodes);
  return { nodes, issues: [...issues], text: templateText(nodes) };
}

export function publicImages(images: readonly CharacterImage[]) {
  const hidden = new Set(images.filter(i => i.hidden).map(i => i.url));
  return images.filter(i => !i.hidden && !hidden.has(i.url));
}

/** 소개·장면·목록 대사에 직접 붙인 주소도 비공개 에셋이면 공개 텍스트에서 가린다. */
export function publicAssetText(text: string, images: readonly Pick<CharacterImage, "url" | "hidden">[]) {
  let value = text;
  for (const image of images) {
    if (image.hidden && image.url) value = value.replaceAll(image.url, "");
  }
  return value === text ? text : value.replace(/!\[[^\]\n]*\]\(\s*\)/g, "");
}

export function introAssets(images: readonly CharacterImage[]) {
  return imageAssets(publicImages(images));
}

/** 비공개 이미지 주소·설명은 빼고, 코드 뒤에 붙은 본문을 나눌 때만 전체 코드 목록을 쓴다. */
export function publicBodyAssets(images: readonly CharacterImage[]) {
  return { assets: introAssets(images), codeBoundaries: imageAssets(images).map(item => item.code), allowedPrefixes: [] };
}

export function introMarkdown(source: string, images: readonly CharacterImage[], state?: ParseState) {
  return parseMarkdown(publicAssetText(source, images), {
    introduction: true,
    images: { ...publicBodyAssets(images), max: INTRO_IMAGES_MAX },
  }, state);
}

/** 상세 응답에는 서버가 다시 검사한 표시 트리만 전달한다. 원문·비공개 코드·전체 에셋은 넣지 않는다. */
export function introContent(design: IntroDesign | null, images: readonly CharacterImage[]): IntroContent | undefined {
  if (!design) return;
  if (design.format === "html") return { format: "html", nodes: introHtml(publicAssetText(design.source, images)).nodes };
  return { format: "markdown", blocks: introMarkdown(design.source, images) };
}

type IntroInput = { description: string; introFormat?: IntroFormat; images: readonly CharacterImage[] };

export function storedIntroduction({ description, introFormat, images }: IntroInput) {
  const source = description.trim();
  if (!introFormat || introFormat === "plain") return { description: publicAssetText(source, images), introDesign: null };
  const introDesign = { format: introFormat, source };
  const text = introFormat === "html" ? introHtml(source).text : markdownText(introMarkdown(source, images));
  return { description: publicAssetText(text, images), introDesign };
}

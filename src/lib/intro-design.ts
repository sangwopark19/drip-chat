import type { Character, CharacterImage } from "@/db/schema";
import { imageAssets, markdownText, parseMarkdown, type MdBlock, type ParseState } from "@/lib/chat-markdown";
import { CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { designHtml } from "@/lib/design-html";
import { STATUS_TEMPLATE_LIMITS, templateText, type StatusTemplateNode, type StatusTemplateElement } from "@/lib/status-template";

export type IntroDesign = NonNullable<Character["introDesign"]>;
export type IntroFormat = "plain" | IntroDesign["format"];
export const INTRO_IMAGES_MAX = 5;
export const INTRO_HTML_MAX = STATUS_TEMPLATE_LIMITS.chars;
export const introLimit = (format?: IntroFormat) => format === "html" ? INTRO_HTML_MAX : CHARACTER_DESCRIPTION_MAX;
export type IntroContent = { format: "markdown"; blocks: MdBlock[] } | { format: "html"; nodes: IntroNode[] };

export type IntroNode = string | (Omit<StatusTemplateElement, "c"> & { c?: IntroNode[]; asset?: { url: string; alt: string } });
const INTRO_IMAGE_TOKEN = /img:(?:\[([^\]\n]{1,40})\]|([\p{L}\p{N}_-]{1,40}))/giu;

// 여러 서식에 나눠 쓴 주소도 디코딩된 글 전체에서 위치를 찾고 해당 글자만 가린다.
function redactHiddenUrls(nodes: StatusTemplateNode[], images: readonly CharacterImage[]) {
  const hidden = images.filter(i => i.hidden && i.url);
  if (!hidden.length) return;
  let text = "";
  function visit(list: StatusTemplateNode[], replace: (s: string) => string) {
    list.forEach((node, i) => {
      if (typeof node === "string") list[i] = replace(node);
      else if (node.c) visit(node.c, replace);
    });
  }
  visit(nodes, s => { text += s; return s; });
  const mask = new Uint8Array(text.length);
  for (const { url } of hidden) {
    for (let i = text.indexOf(url); i >= 0; i = text.indexOf(url, i + url.length)) mask.fill(1, i, i + url.length);
  }
  let at = 0;
  visit(nodes, s => s.replace(/[\s\S]/g, c => mask[at++] ? "" : c));
}

/** HTML도 주소 대신 공개 에셋 코드를 쓴다. 원문은 편집 전용이며, 공개 트리에는 사용한 그림만 남긴다. */
export function introHtml(source: string, images: readonly CharacterImage[] = []) {
  const parsed = designHtml(source);
  redactHiddenUrls(parsed.nodes, images);
  const codes = imageAssets(images).map(a => a.code.toLowerCase()).sort((a, b) => b.length - a.length);
  const assets = new Map(introAssets(images).map(a => [a.code.toLowerCase(), a]));
  const labels: string[] = [];
  let missing = 0;
  let overflow = false;
  const expand = (nodes: StatusTemplateNode[]): IntroNode[] => nodes.flatMap((n): IntroNode[] => {
    if (typeof n !== "string") return [{ ...n, c: expand(n.c ?? []) }];
    const text = n;
    const out: IntroNode[] = [];
    let start = 0;
    for (const match of text.matchAll(INTRO_IMAGE_TOKEN)) {
      if (start < match.index) out.push(text.slice(start, match.index));
      start = match.index + match[0].length;
      const bare = match[2]?.toLowerCase();
      const code = bare ? codes.find(c => bare.startsWith(c)) : match[1].trim().toLowerCase();
      if (bare && code) start -= bare.length - code.length;
      const asset = code && assets.get(code);
      if (!asset) missing++;
      else if (labels.length >= INTRO_IMAGES_MAX) overflow = true;
      else {
        const alt = publicAssetText(asset.alt, images);
        labels.push(alt);
        out.push({ t: "span", asset: { url: asset.url, alt } });
      }
    }
    if (start < text.length) out.push(text.slice(start));
    return out;
  });
  const nodes = expand(parsed.nodes);
  const issues = [...parsed.issues];
  if (missing) issues.push("표시할 수 없는 그림이 " + missing + "장 있어요. 에셋 코드와 공개 여부를 확인하세요.");
  const error = parsed.error || (overflow ? "작품 소개에는 공개 에셋을 5장까지 넣을 수 있어요." : undefined);
  return { nodes, issues, error, labels, text: templateText(nodes) };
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
  if (design.format === "html") return { format: "html", nodes: introHtml(design.source, images).nodes };
  return { format: "markdown", blocks: introMarkdown(design.source, images) };
}

type IntroInput = { description: string; introFormat?: IntroFormat; images: readonly CharacterImage[] };

export function storedIntroduction({ description, introFormat, images }: IntroInput) {
  const source = description.trim();
  if (!introFormat || introFormat === "plain") return { description: publicAssetText(source, images), introDesign: null };
  const introDesign = { format: introFormat, source };
  const text = introFormat === "html" ? introHtml(source, images).text : markdownText(introMarkdown(source, images));
  return { description: publicAssetText(text, images), introDesign };
}

import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { chatSpeakers, findCastMember, openingCast, resolveCastSpeaker, type ResolvedSpeaker } from "./cast-format";
import { fillOpening, fillPlaceholders } from "./chat-format";
import { imageAssets, MULTI_IMAGE_MAX, parseMarkdown, type BodyImages, type ParseState } from "./chat-markdown";
import { segmentReply, type ChatSegment } from "./chat-segments";
import { profileImages } from "./public-character";
import { publicAssetText, publicBodyAssets } from "./intro-design";

export function sceneImages(images: readonly CharacterImage[]): BodyImages {
  return { ...publicBodyAssets(images), max: MULTI_IMAGE_MAX, codesOnly: true };
}

/** 편집기에서만 사용한다. 코드 블록 안의 예시와 본문 이미지 자리를 같은 파서로 구별한다. */
export function sceneImageIssues(text: string, images: readonly CharacterImage[]) {
  const state: ParseState = { images: 0 };
  parseMarkdown(text, { images: sceneImages(images) }, state);
  const all: ParseState = { images: 0 };
  parseMarkdown(text, { images: { assets: imageAssets(images), allowedPrefixes: [], max: Infinity, codesOnly: true } }, all);
  return { privateCount: (state.missing ?? 0) - (all.missing ?? 0), missing: all.missing ?? 0, overflow: state.overflow ?? 0 };
}

/** 코드가 아닌 글·코드 예시에 직접 붙인 비공개 파일 주소도 공개용 문자열에서 제외한다. */
export function publicScenario<T extends Pick<StartingScenario, "title" | "situation" | "firstMessage" | "playGuide" | "recommendedPersonas" | "date" | "location">>(
  scenario: T, images: readonly CharacterImage[],
) {
  const clean = (text: string) => publicAssetText(text, images);
  return {
    ...scenario, title: clean(scenario.title), situation: clean(scenario.situation), firstMessage: clean(scenario.firstMessage),
    ...(scenario.recommendedPersonas ? { recommendedPersonas: scenario.recommendedPersonas.map(p => ({ name: clean(p.name), description: clean(p.description) })) } : {}),
    playGuide: clean(scenario.playGuide ?? ""), date: clean(scenario.date ?? ""), location: clean(scenario.location ?? ""),
  };
}


/**
 * 제작자가 준비한 첫 답장. index는 저장된 배열의 원래 번호다. 상세에서 고른 답장을 대화방이 같은 번호로 찾으므로 빈 칸을 걸러도 다시 매기지 않는다.
 * 비회원이 보낼 수 있는 길이(max)를 넘는 답장은 뺀다.
 */
export function openingReplies(
  scenario: Pick<StartingScenario, "replySuggestions">, names: { user: string; char: string }, images: readonly CharacterImage[], max: number,
) {
  return (scenario.replySuggestions ?? [])
    .map((text, index) => ({ index, text: publicAssetText(fillPlaceholders(text, names), images).trim() }))
    .filter(({ text }) => text && text.length <= max);
}

/** 상세 화면에 보낼 조각. 별명은 서버에서만 해석하고 설정·에셋 목록을 넘기지 않는다. */
export function publicScene(
  raw: StartingScenario,
  names: { user: string; char: string },
  cast: CastMember[],
  images: CharacterImage[],
) {
  const scenario = publicScenario(raw, images);
  const { visibleImages: visible } = profileImages(images, cast);
  const bodyImages = sceneImages(images);
  const mainImage = visible.find(i => i.id === images[0]?.id);
  const main: ResolvedSpeaker = { name: names.char, imageUrl: mainImage?.url, imageFace: mainImage?.face };
  const { speakers, resolveOpening } = chatSpeakers(names.char, names.user, cast, visible);
  const faces = new Map<string, Pick<ResolvedSpeaker, "name" | "imageUrl" | "imageFace" | "player">>();
  const first = openingCast(scenario, cast).speaker;
  // 전체 명단으로 별명·화자 표시를 인식한 뒤 공개용 이름만 남긴다. 본문 문장은 바꾸지 않는다.
  const unnamed: ResolvedSpeaker = { name: "등장인물" };
  const publicSpeaker = (speaker: string) => {
    const resolved = resolveOpening(speaker) ?? main;
    return !resolved.player && findCastMember(cast, resolved.name)?.hideOnProfile ? unnamed : resolved;
  };
  const fill = (text: string) => fillPlaceholders(text, names);

  function read(text: string, source: "situation" | "opening"): ChatSegment[] {
    const parts = segmentReply(fillOpening(text.trim(), names), { source, speakers, images: bodyImages, blockSpeaker: name => publicSpeaker(name).name }) ?? [];
    return parts.map((part) => {
      if (part.type !== "dialogue" || !part.speaker) return part;
      const { name, imageUrl, imageFace, player } = publicSpeaker(part.speaker);
      faces.set(name, { name, imageUrl, imageFace, player });
      return { ...part, speaker: name };
    });
  }

  const firstFace = first?.hideOnProfile ? unnamed : first ? resolveCastSpeaker(first.name, cast, visible) : main;
  return {
    title: fill(scenario.title),
    meta: [scenario.date, scenario.location].filter(Boolean).map(fill).join(" · "),
    playGuide: fill(scenario.playGuide),
    situation: read(scenario.situation, "situation"),
    opening: read(scenario.firstMessage, "opening"),
    first: { name: firstFace.name, imageUrl: firstFace.imageUrl, imageFace: firstFace.imageFace },
    faces: [...faces.values()],
  };
}

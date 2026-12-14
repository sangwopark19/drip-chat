import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { chatRoster, openingCast, resolveCastSpeaker, speakerResolver, type ResolvedSpeaker } from "./cast-format";
import { fillPlaceholders } from "./chat-format";
import { NO_BODY_IMAGES } from "./chat-markdown";
import { segmentReply, type ChatSegment } from "./chat-segments";

/** 상세 화면에 보낼 조각. 별명은 서버에서만 해석하고 설정·에셋 목록·추천 답변을 넘기지 않는다. */
export function publicScene(
  scenario: StartingScenario,
  names: { user: string; char: string },
  cast: CastMember[],
  images: CharacterImage[],
) {
  const visible = images.filter((image) => !image.hidden);
  const main: ResolvedSpeaker = { name: names.char, imageUrl: images[0]?.hidden ? undefined : images[0]?.url };
  const resolve = speakerResolver({ mainName: names.char, userName: names.user, cast, images: visible });
  const speakers = chatRoster(cast, names.char, names.user);
  const faces = new Map<string, { name: string; imageUrl?: string; player?: boolean }>();
  const first = openingCast(scenario, cast).speaker;
  const fill = (text: string) => fillPlaceholders(text, names);

  function read(text: string, source: "situation" | "opening"): ChatSegment[] {
    const parts = segmentReply(fill(text), { source, speakers, images: NO_BODY_IMAGES }) ?? [];
    return parts.map((part) => {
      if (part.type !== "dialogue" || !part.speaker) return part;
      const { name, imageUrl, player } = resolve(part.speaker) ?? main;
      faces.set(name, { name, imageUrl, player });
      return { ...part, speaker: name };
    });
  }

  const firstFace = first ? resolveCastSpeaker(first.name, cast, visible) : main;
  return {
    title: fill(scenario.title),
    meta: [scenario.date, scenario.location].filter(Boolean).map(fill).join(" · "),
    playGuide: fill(scenario.playGuide),
    situation: read(scenario.situation, "situation"),
    opening: read(scenario.firstMessage, "opening"),
    first: { name: firstFace.name, imageUrl: firstFace.imageUrl },
    faces: [...faces.values()],
  };
}

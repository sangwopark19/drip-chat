import "server-only";
import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { castFaceImage } from "@/lib/cast-assets";
import { decodeSpeakerMarks, encodeSpeakerMarks, findCastMember, publicCast } from "@/lib/cast-format";
import { storedFace } from "@/lib/face-frame";
import { profileImages } from "@/lib/public-character";
import { mobileCoverId } from "@/lib/validation/mobile-studio";
import type { RoomArt } from "./room-images";
import { fillOpening } from "@/lib/chat-format";
import { IMAGE_CODE_MAX, IMAGE_CODE_RE } from "@/lib/chat-markdown";
import { appText } from "./reader-text";

/** ID와 선택한 시작 장면이 유일하게 대응할 때만 승인된 설정을 연다. */
export function selectedScene(scenes: StartingScenario[] | null, key: string | null) {
  if (!key || !Array.isArray(scenes)) return;
  const matches = scenes.filter(scene => scene?.id === key);
  return matches.length === 1 ? matches[0] : undefined;
}

export function approvedOpening(
  scene: StartingScenario | undefined, char: string, user: string, cast: CastMember[],
) {
  if (!scene) return;
  const { title, situation, firstMessage } = scene;
  if (![title, situation, firstMessage].every(value => typeof value === "string")) return;
  const names = { char, user: user.trim() || "나" };
  // 소개에 숨긴 인물과 별명은 첫 장면에도 표시하지 않는다.
  const body = (value: string) => decodeSpeakerMarks(encodeSpeakerMarks(fillOpening(value, names), cast, name => {
    const actor = findCastMember(cast, name);
    return actor?.hideOnProfile ? "등장인물" : actor?.name ?? name;
  }));
  const opening = {
    title: fillOpening(title, names),
    situation: body(situation),
    firstMessage: body(firstMessage),
  };
  if (!appText(Object.values(opening).join("\n")) || (!opening.situation.trim() && !opening.firstMessage.trim())) return;
  const publicField = (value?: string) => {
    if (typeof value !== "string" || !value.trim()) return "";
    const filled = fillOpening(value.trim(), names);
    return appText(filled) ? filled : "";
  };
  const playGuide = publicField(scene.playGuide);
  const replySuggestions = scene.replySuggestions?.map(publicField).filter(Boolean);
  const actor = cast.find(c => c.id === scene.firstSpeakerId);
  const speaker = actor?.hideOnProfile ? "등장인물" : publicField(actor?.name);
  return {
    ...opening,
    ...(speaker && { speaker }),
    ...(playGuide && { playGuide }),
    ...(replySuggestions?.length && { replySuggestions }),
  };
}

/** 작품 원본의 URL·내부 식별자를 제외한다. 파일을 받을 때 appCover에서 판과 차단 여부도 다시 대조한다. */
export function approvedIllustrations(images: CharacterImage[] = [], cast: CastMember[] = []): RoomArt {
  const { visibleImages } = profileImages(images, cast);
  const files = visibleImages.flatMap(image => {
    const coverId = typeof image.url === "string" && mobileCoverId(image.url);
    return coverId ? [{ ...image, coverId, face: storedFace(image.face) }] : [];
  });
  const cover = files.find(f => f.id === images[0]?.id);
  const speakers = publicCast(cast).filter(c => appText(c.name)).map(actor => {
    const picture = castFaceImage(actor, files);
    return { name: actor.name, coverId: picture?.coverId, face: picture?.face };
  });
  const assets = files.flatMap(({ id, emotion, coverId }) => {
    const code = images.find(img => img.id === id)?.code?.trim();
    if (id === cover?.id || !code || !IMAGE_CODE_RE.test(code) || code.length > IMAGE_CODE_MAX || !appText(code) || !appText(emotion)) return [];
    return [{ code, emotion, coverId }];
  });
  return {
    ...(cover && { coverId: cover.coverId, face: cover.face }),
    ...(speakers.length && { speakers }),
    ...(assets.length && { assets }),
  };
}

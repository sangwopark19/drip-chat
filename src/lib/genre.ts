import { tagKey } from "@/lib/discover";
import { pairingFilterOf } from "@/lib/pairing";

export const GENRE_LABELS = {
  bl: "BL",
  hl: "HL",
  gl: "GL",
  romance: "로맨스·로판",
  "drip-only": "아른 온리",
};
export type Genre = keyof typeof GENRE_LABELS;
export type Collection = {
  romanceOnly?: boolean;
  unpairedOnly?: boolean;
  exclusiveOnly?: boolean;
  pairing?: string;
  generalOnly?: boolean;
};

/** 작품에 등록된 장르만 사용한다. 미지정은 전체와 구별한다. */
export function genreFilter(genre: Genre, filter?: string): Collection {
  if (genre === "bl" || genre === "hl" || genre === "gl") return { pairing: genre };
  return {
    ...(genre === "romance" ? { romanceOnly: true } : { exclusiveOnly: true }),
    ...(filter === "none" ? { unpairedOnly: true } : { pairing: pairingFilterOf(filter) }),
  };
}

/** 링크에 있는 임의 문구·다른 분류에서 쓰던 태그를 새 화면의 버튼이나 검색 조건으로 쓰지 않는다. 대소문자만 다르면 목록에 있는 이름으로 맞춘다. */
export function visibleTopic(topic: string | undefined, options: string[]) {
  return topic && options.find(option => tagKey(option) === tagKey(topic));
}

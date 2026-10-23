/*
 * 성인 콘텐츠 수위 (관리자 설정 adultContentLevel). 성인 인증을 마치고 성인 콘텐츠 보기를 켠 사용자가
 * 성인 캐릭터와 대화하거나 성인 이미지를 만들 때 AI가 어디까지 묘사하는지 정한다. 관리자 화면과 서버 생성 경로가 함께 쓴다.
 * - explicit(노골적): 성행위·신체를 검열 없이 묘사하고, 이미지는 세이프 모드를 끄고 성인 장면 모델·성인 전용 모델을 쓴다.
 * - standard(일반): 결제대행사 계약의 음란물 금지에 맞춘 수위. 연애·스킨십·성적 긴장감까지만 쓰고 성행위는 암시로 넘긴다.
 *   이미지는 모두 세이프 모드(노출을 흐리게 가림)로 만들고 성인 장면·본문 장면 이미지와 성인 전용 이미지 모델을 쓰지 않는다.
 * 바꾸면 다음 답변·이미지부터 적용된다. 이미 만든 대화·이미지와 작가가 쓴 소개·첫 장면은 바꾸지 않는다.
 */

export const ADULT_CONTENT_LEVELS = ["explicit", "standard"] as const;
export type AdultContentLevel = (typeof ADULT_CONTENT_LEVELS)[number];

/** 저장된 값이 없을 때: 이 설정이 생기기 전의 운영 방식(노골적 수위)을 그대로 쓴다 */
export const DEFAULT_ADULT_CONTENT_LEVEL: AdultContentLevel = "explicit";

export function parseAdultContentLevel(value: unknown): AdultContentLevel {
  return ADULT_CONTENT_LEVELS.find((level) => level === value) ?? DEFAULT_ADULT_CONTENT_LEVEL;
}

/** 관리자 화면 안내 */
export const ADULT_CONTENT_LEVEL_INFO: Record<AdultContentLevel, { label: string; summary: string; points: string[] }> = {
  explicit: {
    label: "노골적 수위",
    summary: "성인 대화에서 성행위와 신체를 검열 없이 묘사하고 노출 이미지도 만들어요.",
    points: [
      "대화: 성인 등장인물 사이의 성적 장면을 신체·행위·대사까지 그대로 묘사해요.",
      "장면 이미지: 성인 장면 이미지 모델로 노출·성행위까지 그리고, 본문 장면 이미지를 쓸 수 있어요.",
      "AI 이미지: 세이프 모드를 끈 성인 이미지와 성인 전용 이미지 모델을 쓸 수 있어요.",
    ],
  },
  standard: {
    label: "일반 수위",
    summary: "연애·스킨십·성적 긴장감까지만 다루고, 성행위는 암시와 장면 전환으로 넘겨요.",
    points: [
      "대화: 성기·성행위를 노골적으로 묘사하지 않고, 캐릭터 설정·유저노트가 원해도 이 수위를 지켜요.",
      "장면 이미지: 일반 장면 이미지 모델로 노출 없이 그리고, 본문 장면 이미지는 쉬어요.",
      "AI 이미지: 모든 이미지를 세이프 모드(노출을 흐리게 가림)로 만들고, 성인 이미지 선택과 성인 전용 모델을 숨겨요.",
    ],
  },
};

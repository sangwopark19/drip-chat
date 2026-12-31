import { CREATIVES, creativeKey } from "@/lib/ads/creatives";
import { communitySource } from "@/lib/community-entry";
import type { StartingScenario } from "@/db/schema";
import { isPublicWork } from "@/lib/public-work";

export const AD_WORK = "dab8d2e7-ce74-42bb-a83f-8f20672f5f6f";
export const AD_START = "8GqvewwBjxjM";
/** 가입 없이 받는 답변 수. 작품마다가 아니라 브라우저마다 센다. */
export const GUEST_LIMIT = 5;
export const GUEST_TEXT_MAX = 500;
export const GUEST_TTL = 24 * 60 * 60;
/**
 * 아무것도 쓰지 않고 이야기를 이어갈 때 보내는 글. 회원 방의 이어가기(lib/chat/memory-text.ts CONTINUE_STORY_TURN)와 같은 글이다.
 * 답변 한 번으로 세고, 화면과 가입 뒤의 방에는 내 말로 남기지 않는다.
 */
export const GUEST_CONTINUE = "(이야기를 계속 이어가 주세요)";

// 광고의 마지막 컷과 대사를 버전별로 보존한다. 원작이나 일반 대화방의 첫 장면은 바꾸지 않는다.
export const openings = {
  wish: {
    situation: "크리스마스이브, 3년 전 헤어진 성현이 선물 상자에 담겨 왔다. 반품 사유에 ‘성격 하자’를 체크하자 성현이 송장을 들여다본다.",
    firstMessage: "야. 반품 사유에 성격 하자는 뭐냐?\n…네가 나 갖고 싶다고 빌었냐?",
    replySuggestions: ["난 소원 빈 적 없는데? 그럼, 네가 빌었어?", "반품 사유 하나 더 추가해도 돼?"],
  },
  box: {
    situation: "크리스마스이브 자정, 선물 상자에서 노크 소리가 났다. 뚜껑을 열자 3년 전 헤어진 성현이 나를 올려다본다. 송장엔 ‘가장 그리워하는 것을 배송했습니다’라고 적혀 있다.",
    firstMessage: "……너냐? 나 납치한 게?",
    replySuggestions: ["잠깐, 난 주문한 적 없는데?", "*상자를 다시 닫으려 한다* 반품할게."],
  },
};
export type AdScene = keyof typeof openings;
export function isScene(value: unknown): value is AdScene {
  return typeof value === "string" && Object.hasOwn(openings, value);
}

type EntryQuery = Record<string, string | string[] | undefined>;

export function advertisedScene(id: string, query: EntryQuery): AdScene | null {
  const { utm_source: source, utm_medium: medium, utm_campaign: campaign, utm_content: creative } = query;
  if (id !== AD_WORK || medium !== "paid_social" || query.scene !== undefined || query.tab !== undefined) return null;
  const key = creativeKey(source, campaign, creative);
  if (!key || Array.isArray(query.utm_term)) return null;
  // 같은 광고명으로 비용을 수집하는 쇼츠 두 편 중 릴스 A만 상자 장면이다.
  if (key === "return_dialogue" && query.utm_term === "meta_reel_a") return "box";
  return CREATIVES[key].scene;
}

/** 광고가 아닌 커뮤니티 글의 링크. 글에 인용한 대사로 시작하고, 상세 화면의 장면·댓글 링크는 체험으로 바꾸지 않는다. */
export function communityScene(id: string, query: EntryQuery): AdScene | null {
  if (id !== AD_WORK || query.scene !== undefined || query.tab !== undefined) return null;
  return communitySource(query) ? "wish" : null;
}

export function roomScenario(character: { id: string; scenarios: StartingScenario[] }, room: { scenarioIndex: number; adScene?: string | null }) {
  const base = character.scenarios[room.scenarioIndex] ?? character.scenarios[0] ?? null;
  if (character.id !== AD_WORK || !isScene(room.adScene)) return base;
  const scene = character.scenarios.find(s => s.id === AD_START);
  return scene ? { ...scene, ...openings[room.adScene], firstSpeakerId: undefined } : base;
}

type Work = { id: string; scenarios: StartingScenario[] } & Parameters<typeof isPublicWork>[0];

/** 전체 이용가로 전체 공개한 작품만 가입 없이 연다. 링크 공개, 심사 중, 숨김, 성인 작품은 제외한다. */
export function guestEligible(work: Work) {
  return isPublicWork(work) && work.scenarios.length > 0;
}

/** 체험의 장면 값은 광고 도입 이름이거나 작품의 시작 설정 ID다. 가입 뒤 방에서 쓸 원래 시작 설정 ID를 돌려준다. */
export function sceneStart(scene: string) {
  return isScene(scene) ? AD_START : scene;
}

/** 체험을 시작한 장면. 광고 도입은 광고한 작품에만 쓰고, 지워진 시작 설정을 다른 장면으로 바꾸지 않는다. */
export function guestScenario(work: Pick<Work, "id" | "scenarios">, scene: string): StartingScenario | null {
  if (isScene(scene) && work.id !== AD_WORK) return null;
  const start = work.scenarios.findIndex(s => s.id === sceneStart(scene));
  return start < 0 ? null : roomScenario(work, { scenarioIndex: start, adScene: scene });
}

/** 상세 화면에서 고른 장면으로 연 체험. 광고 도입은 광고·커뮤니티 주소로만 연다. */
export function chosenScene(work: Pick<Work, "id" | "scenarios">, query: EntryQuery): string | null {
  const { scene, trial } = query;
  return trial === "1" && typeof scene === "string" && !isScene(scene) && guestScenario(work, scene) ? scene : null;
}

/** 이름이 없는 비회원을 부르는 말. 광고 도입은 1인칭으로 썼고, 작품의 시작 장면은 상세 화면처럼 '당신'으로 채운다. */
export function guestName(scene: string) {
  return isScene(scene) ? "나" : "당신";
}

export type GuestView = {
  id: string;
  /** 대화 중인 작품 */
  work: string;
  scene: string;
  /** answer의 화자 표시는 경계 글자로 바꾼 글이다 (cast-format.ts encodeSpeakerMarks) */
  turns: { text: string; answer: string; /** 성인 인증을 함께 안내하는 답변 */ adult?: true }[];
  /** 이 브라우저에 남은 무료 답변 수. 다른 작품에서 쓴 횟수도 뺀 값이다. */
  left: number;
  /** 마지막 답변 뒤에 고를 답장. 아직 만들지 않았으면 없고, 만들었는데 쓸 것이 없으면 빈 목록이다. */
  next?: string[];
};

/** 상세 화면의 대화 시작 버튼이 여는 체험 주소 */
export function trialPath(work: string, scene: string) {
  return `/character/${work}?${new URLSearchParams({ scene, trial: "1" })}`;
}

/** 가입·로그인 뒤 체험 대화를 잇는 주소. adult면 대화를 저장한 다음 성인 인증 화면을 연다. */
export function guestPath(id: string, adult = false) {
  return "/chat/guest?resume=" + id + (adult ? "&adult=1" : "");
}

export function guestResumeId(next: string) {
  const id = /^\/chat\/guest\?resume=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:&adult=1)?$/.exec(next)?.[1];
  return id || undefined;
}

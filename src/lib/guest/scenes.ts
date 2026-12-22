import { CREATIVES, creativeKey } from "@/lib/ads/creatives";
import { communitySource } from "@/lib/community-entry";
import type { StartingScenario } from "@/db/schema";

export const AD_WORK = "dab8d2e7-ce74-42bb-a83f-8f20672f5f6f";
export const AD_START = "8GqvewwBjxjM";
export const GUEST_LIMIT = 5;
export const GUEST_TEXT_MAX = 500;
export const GUEST_TTL = 24 * 60 * 60;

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
  return key ? CREATIVES[key].scene : null;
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

export type GuestView = {
  id: string;
  scene: AdScene;
  turns: { text: string; answer: string }[];
};

export function guestPath(id: string) {
  return "/chat/guest?resume=" + id;
}

export function guestResumeId(next: string) {
  const id = /^\/chat\/guest\?resume=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(next)?.[1];
  return id || undefined;
}

/** 링크에 실을 정보는 공개 작품과 시작 설정, 배포 형태뿐이다. 초대 등록과 유입 통계는 별개다. */
export type ShareWork = { id: string; key: string; name: string };
export type ShareScene = { id: string; key: string; title: string; preview: string };
export type ShareSource = "own" | "cross" | "home" | "link" | "card";
export type ShareData = {
  scenes: ShareScene[];
  source: ShareWork | null;
  official: boolean;
};

export function sceneLink(work: string, scene: ShareScene, maker: ShareWork | null, official: boolean,
  card: boolean, alternative: string | undefined, withInvite: boolean) {
  const kind: ShareSource = official ? "home" : maker ? maker.id === work ? "own" : "cross" : card ? "card" : "link";
  const params = new URLSearchParams({
    scene: scene.id,
    ref: `w-${scene.key}-${kind}`,
    utm_source: official ? "areun" : maker ? `maker_${maker.key}` : "reader",
    utm_medium: official ? "owned" : maker ? "creator" : "share",
    utm_campaign: "scene_share",
    utm_content: `${kind}-${scene.key}`,
  });
  if (card) {
    params.set("card", "1");
    if (alternative && alternative !== scene.id) params.set("alt", alternative);
  }
  // 초대 코드나 계정 식별자를 주소에 넣지 않는다. 공개 원작을 서버에서 다시 확인한다.
  if (withInvite && maker && !official) params.set("inviteWork", maker.id);
  return `/character/${work}?${params}`;
}

export function cardQuestion(scene: ShareScene, other?: ShareScene) {
  return other
    ? { prompt: "어느 장면에서 시작할까요?", options: [scene.title, other.title] }
    : { prompt: "이 순간, 당신이라면?", options: ["먼저 말을 건다", "잠시 상황을 살핀다"] };
}

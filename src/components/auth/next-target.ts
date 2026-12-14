/*
 * 로그인·가입 뒤 돌아갈 주소(next, safeNext를 거친 값)에서 '어떤 캐릭터 때문에 왔는지'를 읽는다 (순수 함수).
 * 대화 시작은 서명된 표(/chat/start?ticket=…)로, 상세 화면의 좋아요·댓글 등은 캐릭터 경로로 온다.
 */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CHARACTER_PATH = new RegExp(`^/character/(${UUID})(?:/|$)`, "i");

export type NextTarget = { kind: "chat-start"; ticket: string } | { kind: "character"; characterId: string } | null;

export function nextTarget(next: string): NextTarget {
  let url: URL;
  try {
    url = new URL(next, "https://drip.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "https://drip.invalid") return null;
  if (url.pathname === "/chat/start") {
    const ticket = url.searchParams.get("ticket");
    return ticket ? { kind: "chat-start", ticket } : null;
  }
  const character = CHARACTER_PATH.exec(url.pathname);
  // 편집 화면(/character/<id>/edit)은 제작자 본인 화면이라 맥락으로 보여 주지 않는다.
  if (character && !url.pathname.slice(character[0].length).startsWith("edit")) {
    return { kind: "character", characterId: character[1].toLowerCase() };
  }
  return null;
}

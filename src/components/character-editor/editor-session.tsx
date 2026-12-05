"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CharacterEditor, type CharacterEditorProps } from "./character-editor";
import { nextEditorSession } from "./editor-session-key";

/*
 * 제작 화면을 들어올 때마다 새 편집 세션으로 연다.
 *
 * cacheComponents를 켜면 Next.js가 떠난 화면을 지우지 않고 React <Activity>로 숨겨 두었다가(최근 3개 경로)
 * 같은 주소로 돌아오면 그 상태를 그대로 되살린다(node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md).
 * 그래서 /character/new에서 첫 임시 저장(→ /character/<id>/edit로 router.replace) 뒤 사이드바 「캐릭터 제작」을 누르면
 * 숨겨 둔 /character/new 편집기가 앞 작품의 초안과 캐릭터 ID를 들고 다시 보였고, 저장하면 그 작품을 덮어썼다.
 *
 * router.bfcacheId는 push·replace로 새로 들어올 때마다 바뀌고 뒤로·앞으로 가기·router.refresh()·검색어만 바뀐 이동에서는 그대로다.
 * 이 값을 key로 써서 링크로 들어올 때마다 서버가 준 초안(새 작품은 빈 초안)으로 새로 시작하게 한다.
 * 탭 이동은 주소의 ?tab=만 바꾸므로 값이 그대로라 초안이 남는다.
 *
 * sessionKey: 같은 경로에서 다른 임시 저장 내역(?draft=)을 열 때도 새로 시작하게 하는 값. 새 내역 ID가 올 때만 새로 시작한다.
 * 탭을 바꾸면 주소에서 ?draft=를 지우므로(history.replaceState), 그 뒤 서버 새로 고침(임시 저장 내역 삭제 등의 refresh())이
 * 빈 값을 주어도 고치던 초안을 버리지 않는다.
 */
export function CharacterEditorSession({ sessionKey = "", ...props }: CharacterEditorProps & { sessionKey?: string }) {
  const { bfcacheId } = useRouter();
  const [session, setSession] = useState({ bfcacheId, draft: sessionKey });
  const current = nextEditorSession(session, bfcacheId, sessionKey);
  // 렌더 중에 이전 값과 비교해 세션을 바꾼다 (React의 '이전 렌더 정보 저장' 패턴, 바로 다시 그린다).
  if (current !== session) setSession(current);
  return <CharacterEditor key={`${current.bfcacheId}:${current.draft}`} {...props} />;
}

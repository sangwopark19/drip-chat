/** 제작 화면 편집 세션 (editor-session.tsx). bfcacheId: 들어온 이동, draft: 연 임시 저장 내역 ID */
export type EditorSession = { bfcacheId: string; draft: string };

/**
 * 다음 편집 세션. 새로 들어왔거나(bfcacheId가 바뀜) 다른 임시 저장 내역을 열었을 때만 새 세션이고, 그 밖에는 같은 객체를 돌려준다.
 * 주소에서 ?draft=가 빠진 것(탭 이동의 replaceState 뒤 서버 새로 고침)은 새 세션이 아니다.
 */
export function nextEditorSession(prev: EditorSession, bfcacheId: string, draft: string): EditorSession {
  if (bfcacheId !== prev.bfcacheId || (draft && draft !== prev.draft)) return { bfcacheId, draft };
  return prev;
}

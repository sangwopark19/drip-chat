"use client";

import { createContext, useContext } from "react";

/** 공통 제작 도구에는 주소나 인증 정보를 주지 않는다. 각 화면에서 허용된 작업만 연결한다. */
export type EditorRequest = (tool: "generate" | "transfer" | "cast/candidates", input: unknown, signal?: AbortSignal) => Promise<Response>;
export const EditorTransport = createContext<EditorRequest | null>(null);

export function useEditorRequest() {
  const request = useContext(EditorTransport);
  if (!request) throw Error("제작 도구의 요청 경로가 연결되지 않았습니다.");
  return request;
}

"use client";

function enableWhileVisible(style: HTMLStyleElement | null) {
  if (!style) return;
  style.media = "";
  return () => {
    style.media = "not all";
  };
}

/**
 * 이 부품을 그린 화면이 보이는 동안만 적용하는 문서 전체 규칙. 서버 HTML에도 들어가 첫 화면부터 적용된다.
 * 떠난 화면은 <Activity>로 DOM에 남으므로 숨겨지면 규칙을 끈다
 * (node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md의 Global styles, hide-app-header.tsx와 같은 방식).
 */
export function PageStyle({ css }: { css: string }) {
  return <style ref={enableWhileVisible}>{css}</style>;
}

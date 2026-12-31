"use client";

/*
 * 이 부품을 그린 화면이 보이는 동안 기본은 1024px 미만, desktop 옵션은 모든 너비에서 앱 상단 바(app/(main)/layout.tsx의 data-app-header)를 숨긴다.
 * 대화방(chat/chat-view.tsx)과 제작 화면(character-editor/character-editor.tsx)이 자기 머리 하나만 쓰려고 그린다.
 * cacheComponents는 떠난 화면을 지우지 않고 <Activity>로 숨겨 DOM에 남겨 두므로, 화면 DOM이 있는지(:has)로 정하면
 * 그 화면에서 다른 화면으로 가도 바가 계속 숨는다. 그래서 규칙을 이 화면의 <style>에 두고, 숨겨지면 ref 정리에서 끈다
 * (node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md의 Global styles). 서버 HTML에도 들어가 첫 화면부터 숨는다.
 * <style>은 상자를 만들지 않아 바깥 칸(xl grid)의 자리 배치에 끼지 않는다.
 */
const HIDE = "[data-app-header] { display: none; }";
/** 바가 숨은 동안 --header-height를 0으로 둬서, 그 값으로 위치를 잡은 sticky 머리가 화면 맨 위에 붙게 한다. */
const ZERO_HEIGHT = ":root { --header-height: 0px; }";
/** 아래쪽 알림을 대화방 입력창 위로 올린다 (app/layout.tsx의 TOAST_OFFSET). */
const LIFT_TOAST = ":root { --toast-lift: 6.5rem; }";

function enableWhileVisible(style: HTMLStyleElement | null) {
  if (!style) return;
  style.media = "";
  return () => {
    style.media = "not all";
  };
}

export function HideAppHeader({ zeroHeight = false, desktop = false, liftToast = false }: { zeroHeight?: boolean; desktop?: boolean; liftToast?: boolean }) {
  const rules = [HIDE, zeroHeight && ZERO_HEIGHT, liftToast && LIFT_TOAST].filter(Boolean).join(" ");
  return <style ref={enableWhileVisible}>{desktop ? rules : `@media not all and (min-width: 64rem) { ${rules} }`}</style>;
}

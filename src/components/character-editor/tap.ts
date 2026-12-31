/**
 * 보이는 크기는 그대로 두고 누름 자리만 가운데에서 사방으로 44px까지 넓힌다.
 * 이미 44px보다 크면 아무 일도 하지 않는다. 부모가 overflow-hidden이면 넓힌 자리가 잘리니 쓰지 않는다.
 * 뒤쪽 pointer-coarse는 ui/button이 터치 화면에서 위아래만 넓히는 값을 덮는다.
 */
export const TAP =
  "relative after:absolute after:inset-[min(0px,(100%-2.75rem)/2)] pointer-coarse:after:inset-x-[min(0px,(100%-2.75rem)/2)]";

/** 편집기 안 메뉴(⋮)의 폭과 항목 높이 */
export const MENU =
  "w-auto min-w-48 max-w-[min(20rem,calc(100vw-1rem))] p-1.5 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-2.5 [&_[role=menuitem]]:px-3";

/** 고르기 목록(Select)의 항목 높이 */
export const OPTIONS = "[&_[role=option]]:min-h-11";

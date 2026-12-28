import type { CSSProperties } from "react";
import { homeSerif } from "@/lib/fonts";

/** 운세 화면은 사이트 테마와 상관없이 늘 밤하늘 색이다. 바깥 요소와 창(Dialog)에 함께 건다. */
export const NIGHT_CLASS = `dark ${homeSerif.variable} bg-background text-foreground [color-scheme:dark]`;
export const NIGHT_STYLE = {
  "--background": "#0b0d1c", "--foreground": "#f3eee6", "--card": "#151933", "--card-foreground": "#f3eee6",
  "--popover": "#151933", "--popover-foreground": "#f3eee6", "--primary": "#e6c992", "--primary-foreground": "#20160a",
  "--secondary": "#1d2244", "--secondary-foreground": "#f3eee6", "--muted": "#1d2244", "--muted-foreground": "#b3b0c4",
  "--accent": "#262c55", "--accent-foreground": "#f6e7c1", "--border": "rgba(230,201,146,.35)", "--input": "rgba(230,201,146,.45)", "--ring": "#f6e7c1",
} as CSSProperties;

/** 목, 화, 토, 금, 수 */
export const ELEMENT_COLORS = ["#6fbf8a", "#e5786d", "#d9b36c", "#d8dbe6", "#6d9fe5"] as const;

/** 카드 번호 순서. U+FE0E를 붙여 휴대폰에서 색 있는 그림 글자로 바뀌지 않게 한다. */
export const TAROT_ICONS = ["○", "✦", "☾", "❀", "♜", "✠", "♡", "➶", "∞", "✧", "◎", "⚖", "⟲", "✝", "⧖", "⛓", "♖", "★", "☽", "☀", "♪", "◍"].map((icon) => icon + "\uFE0E");

/** 가장 많은 오행에 맞춰 막대 높이(0~1)를 정한다 */
export const barRatio = (count: number, counts: readonly number[]) => count / Math.max(4, ...counts);

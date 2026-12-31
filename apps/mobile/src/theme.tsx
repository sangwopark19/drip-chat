import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { Appearance, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * 웹 globals.css의 토큰과 같은 값. 웹 색이 바뀌면 두 벌을 함께 고친다.
 * bg 바탕, card 카드, popover 떠 있는 창, muted 칩·꺼진 면, ink 본문 글, sub 보조 글, hint 옅은 글,
 * line 경계선, field 입력 테두리, brand 로즈(버튼·선택·링크에만), onBrand 로즈 위 글자, danger 위험, onDanger 위험 채움 위 글자.
 */
const light = {
  dark: false,
  bg: "#f7f4f6", card: "#ffffff", popover: "#ffffff", muted: "#ede7ea",
  ink: "#1f1221", sub: "#5d5061", hint: "#6a5d6d", line: "#cfc3ca", field: "#86778b",
  brand: "#9c4370", onBrand: "#ffffff", danger: "#b3261e", onDanger: "#ffffff",
  // 옅은 위험 바탕(10%)과 위험 테두리(25%)
  dangerSoft: "#b3261e1a", dangerLine: "#b3261e40",
  // 스위치의 켜진 면과 손잡이. iOS 26은 손잡이 색을 받지 않고 늘 흰색이라, 켜진 면을 흰 손잡이가 보이는 색으로 둔다.
  switchOn: "#9c4370", knob: "#ffffff",
  // 떠 있는 하단 메뉴의 그림자 세기
  shadow: 0.18,
};
const dark: Palette = {
  dark: true,
  bg: "#18151a", card: "#29242c", popover: "#302934", muted: "#3e3742",
  ink: "#efe6ea", sub: "#d0c6d3", hint: "#b9acbc", line: "#5f5765", field: "#94879c",
  brand: "#f29cc6", onBrand: "#2a0f20", danger: "#ff8a7a", onDanger: "#2b0b08",
  dangerSoft: "#ff8a7a1a", dangerLine: "#ff8a7a40",
  // 로즈(#f29cc6) 위에서는 흰 손잡이가 2:1로 묻힌다. 흰 손잡이와 3.6:1, 카드와 4.1:1인 중간 로즈를 쓴다.
  switchOn: "#cf5f9a", knob: "#ffffff",
  shadow: 0.45,
};
export type Palette = typeof light;
export const palettes = { light, dark };

/** 설정의 “화면 테마”. 웹과 같은 세 가지다. */
export const themes = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof themes)[number];
export const themeNames: Record<ThemeChoice, string> = { system: "기기 설정", light: "라이트", dark: "다크" };

// 기기에 두는 보기 설정이라 로그아웃해도 남는다. 저장한 값이 없으면 웹처럼 어두운 벌이다.
const KEY = "areun.theme";
function stored(): ThemeChoice {
  try {
    const value = SecureStore.getItem(KEY);
    return themes.find((theme) => theme === value) ?? "dark";
  } catch {
    return "dark";
  }
}
/** 기기 확인창·키보드·스위치도 고른 벌을 따르게 한다. */
const apply = (choice: ThemeChoice) => Appearance.setColorScheme(choice === "system" ? "unspecified" : choice);

type Theme = { c: Palette; choice: ThemeChoice; choose: (choice: ThemeChoice) => void };
const Context = createContext<Theme>({ c: dark, choice: "dark", choose: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  // 첫 화면을 그리기 전에 읽어, 밝은 벌을 고른 사람에게 어두운 화면이 번쩍이지 않게 한다.
  const [choice, setChoice] = useState(() => {
    const first = stored();
    apply(first);
    return first;
  });
  const device = useColorScheme();
  const choose = useCallback((next: ThemeChoice) => {
    apply(next);
    setChoice(next);
    SecureStore.setItemAsync(KEY, next).catch(() => {});
  }, []);
  const c = (choice === "system" ? device === "light" : choice === "light") ? light : dark;
  return <Context value={useMemo(() => ({ c, choice, choose }), [c, choice, choose])}>{children}</Context>;
}

/** 지금 벌의 색과 고른 테마 */
export const useTheme = () => use(Context);

type Styles<T> = { [K in keyof T]: ViewStyle | TextStyle | ImageStyle };
/**
 * 색이 든 스타일을 벌마다 한 번씩 만든다. 파일 맨 아래에 `const useS = sheet((c) => ({ … }))`로 두고
 * 컴포넌트 안에서 `const s = useS()`로 쓴다. 테마를 바꾸면 화면을 다시 만들지 않고 색만 바뀐다.
 */
export function sheet<T extends Styles<T>>(make: (c: Palette) => T) {
  const made = new Map<Palette, T>();
  return function useSheet(): T {
    const { c } = use(Context);
    let styles = made.get(c);
    if (!styles) made.set(c, (styles = StyleSheet.create(make(c))));
    return styles;
  };
}

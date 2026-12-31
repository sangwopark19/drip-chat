import { StatusBar } from "expo-status-bar";
import { Stack } from "expo-router";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "../src/theme";
import { Toasts } from "../src/ui";

export default function Layout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Frame />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
/** 상태 표시줄 글자와 화면 밑바탕이 고른 벌을 따른다. */
function Frame() {
  const { c } = useTheme();
  const bar = c.dark ? "light" : "dark";
  // iOS는 화면이 상태 표시줄 글자색을 정한다(Info.plist의 UIViewControllerBasedStatusBarAppearance).
  // 앱 전체에 색을 정하는 예전 방식은 기기 모양이 바뀌는 순간 이전 색이 남아 글자가 묻혔다.
  const ios = Platform.OS === "ios";
  return (
    <Toasts>
      {!ios && <StatusBar style={bar} />}
      <Stack screenOptions={{ headerShown: false, animation: "none", contentStyle: { backgroundColor: c.bg }, ...(ios && { statusBarStyle: bar }) }} />
    </Toasts>
  );
}

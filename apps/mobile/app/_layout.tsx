import { StatusBar } from "expo-status-bar";
import { Stack } from "expo-router";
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
  return (
    <Toasts>
      <StatusBar style={c.dark ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, animation: "none", contentStyle: { backgroundColor: c.bg } }} />
    </Toasts>
  );
}

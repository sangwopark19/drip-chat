import type { ExpoConfig } from "expo/config";

const profile = process.env.EXPO_PUBLIC_AREUN_PROFILE ?? "development";
if (!["development", "production"].includes(profile)) throw Error("profile");
const release = profile === "production";
const build = release ? process.env.EXPO_PUBLIC_AREUN_BUILD ?? "" : "1";
if (!/^[1-9]\d{0,8}$/.test(build)) throw Error("build");
const id = release ? "ai.areun.mobile" : "ai.areun.mobile.dev";
// 상태 표시줄 글자색을 화면이 정한다(app/_layout.tsx의 statusBarStyle). 앱 전체에 정하는 예전 방식은
// 기기 모양이 바뀔 때 이전 색이 남아, 어두운 화면에 검은 글자가 됐다.
const statusBar = { UIViewControllerBasedStatusBarAppearance: true };
const config: ExpoConfig = {
  name: release ? "아른" : "아른 개발",
  icon: "./assets/icon.png",
  slug: "areun",
  version: "1.0.0",
  scheme: release ? "areun" : "areun-dev",
  updates: { enabled: false },
  // 기기 확인창·키보드가 두 벌을 다 쓸 수 있게 연다. 처음 값(어두운 벌)과 고른 값은 앱이 정한다(src/theme.tsx).
  userInterfaceStyle: "automatic",
  platforms: ["ios", "android"],
  ios: {
    bundleIdentifier: id, buildNumber: build, supportsTablet: false,
    ...(release ? {
      associatedDomains: ["applinks:m.areun.ai"],
      entitlements: { "aps-environment": "production" },
      infoPlist: { ...statusBar, CFBundleDevelopmentRegion: "ko", NSPhotoLibraryUsageDescription: "직접 고른 사진을 작품에 추가할 때 사용해요." },
    } : { infoPlist: { ...statusBar, NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } }),
  },
  android: {
    package: id,
    allowBackup: false,
    versionCode: Number(build),
    version: "1.0.2",
    ...(release ? {
      intentFilters: [{ action: "VIEW", autoVerify: true, category: ["BROWSABLE", "DEFAULT"],
        data: [{ scheme: "https", host: "m.areun.ai", path: "/return" }] }],
      ...(process.env.AREUN_GOOGLE_SERVICES ? { googleServicesFile: process.env.AREUN_GOOGLE_SERVICES } : {}),
    } : {}),
    softwareKeyboardLayoutMode: "resize",
    blockedPermissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "com.google.android.gms.permission.AD_ID",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
  },
  plugins: [
    "./plugins/shield",
    ...(release ? ["./plugins/distribution"] : []),
    ["expo-dev-client", { addGeneratedScheme: !release }],
    "expo-router",
    // 시작 화면은 저장한 테마를 읽기 전에 뜬다. 기기 설정과 관계없이 처음 값인 어두운 벌의 바탕색으로 고정한다.
    ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 128, backgroundColor: "#18151a", dark: { image: "./assets/splash.png", backgroundColor: "#18151a" } }],
    "expo-secure-store",
    ["expo-notifications", { defaultChannel: "updates" }],
    ["expo-local-authentication", { faceIDPermission: "잠근 대화를 열 때 Face ID를 사용해요." }],
  ],
};
export default config;

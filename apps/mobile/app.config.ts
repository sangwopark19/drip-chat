import type { ExpoConfig } from "expo/config";

const profile = process.env.EXPO_PUBLIC_AREUN_PROFILE ?? "development";
if (!["development", "production"].includes(profile)) throw Error("profile");
const release = profile === "production";
const build = release ? process.env.EXPO_PUBLIC_AREUN_BUILD ?? "" : "1";
if (!/^[1-9]\d{0,8}$/.test(build)) throw Error("build");
const id = release ? "ai.areun.mobile" : "ai.areun.mobile.dev";
const config: ExpoConfig = {
  name: release ? "아른" : "아른 개발",
  icon: "./assets/icon.png",
  slug: "areun",
  version: "1.0.0",
  scheme: release ? "areun" : "areun-dev",
  updates: { enabled: false },
  platforms: ["ios", "android"],
  ios: {
    bundleIdentifier: id, buildNumber: build, supportsTablet: false,
    ...(release ? {
      associatedDomains: ["applinks:m.areun.ai"],
      entitlements: { "aps-environment": "production" },
      infoPlist: { CFBundleDevelopmentRegion: "ko", NSPhotoLibraryUsageDescription: "직접 고른 사진을 작품에 추가할 때 사용해요." },
    } : { infoPlist: { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } }),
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
    ["expo-splash-screen", { image: "./assets/icon.png", imageWidth: 128, backgroundColor: "#fffcfa" }],
    "expo-secure-store",
    ["expo-notifications", { defaultChannel: "updates" }],
    ["expo-local-authentication", { faceIDPermission: "잠근 대화를 열 때 Face ID를 사용해요." }],
  ],
};
export default config;

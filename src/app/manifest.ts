import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/config";
import { THEME_BACKGROUND } from "@/lib/web-app";

/**
 * 홈 화면에 추가하면 주소창 없이 앱처럼 열리게 하는 설정 (/manifest.webmanifest).
 * 설치를 권하는 곳은 components/web-app/install.tsx. 아이콘은 app/icon.svg로 만들었다.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: "여성향 AI 캐릭터 채팅",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: THEME_BACKGROUND.light,
    theme_color: THEME_BACKGROUND.light,
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

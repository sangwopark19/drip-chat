import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "next-themes";
import { SaveSignupRef } from "@/components/marketing/save-signup-ref";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeColor } from "@/components/web-app/theme-color";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import "./pretendard.css";
import "./globals.css";

export const metadata: Metadata = {
  // 공유 미리보기 이미지(opengraph-image.tsx)를 운영 주소 기준 절대 URL로 만든다.
  metadataBase: process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL) : undefined,
  title: { default: "아른", template: "%s | 아른" },
  description: "다정공부터 집착남까지, BL·HL·GL 캐릭터와 나만의 이야기를 이어 가는 여성향 AI 캐릭터 채팅이에요.",
  // og 제목·설명은 넣지 않는다. 비워 두면 Next가 각 페이지의 title·description으로 채운다(캐릭터 페이지는 캐릭터 이름).
  openGraph: { type: "website", siteName: "아른", locale: "ko_KR" },
  // iPhone 홈 화면에 추가할 때의 이름. 나머지 웹앱 설정은 app/manifest.ts
  appleWebApp: { title: "아른" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const TOAST_OFFSET = {
  top: "calc(env(safe-area-inset-top) + 4.25rem)",
  bottom: "calc(max(var(--bottom-nav), 1rem) + 0.5rem + var(--toast-lift, 0px))",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={cn("h-full", homeSerif.variable)} suppressHydrationWarning>
      <body className="min-h-full bg-background text-foreground antialiased">
        {/* 테마를 고른 적이 없으면 어두운 화면이다. 고른 값(기기 설정·라이트·다크)은 브라우저에 남아 그대로 쓴다. */}
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem storageKey="areun-theme">
          <ThemeColor />
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          {/* 떠 있는 하단 메뉴를 덮지 않게 그 위에 띄운다 */}
          <Toaster position="bottom-center" offset={TOAST_OFFSET} mobileOffset={TOAST_OFFSET} />
        </ThemeProvider>
        <Suspense fallback={null}><SaveSignupRef /></Suspense>
      </body>
    </html>
  );
}

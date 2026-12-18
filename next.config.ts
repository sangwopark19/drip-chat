import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 같은 폴더에서 개발 서버를 따로 띄울 때 빌드 폴더를 분리할 수 있다 (기본 .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // 16.4.6에서 빌드 캐시 복원 시 이전 globals.css와 새 유틸리티가 섞였다.
  // next dev의 캐시와 런타임 데이터 캐시는 유지한다. 재현 방법은 docs/DEPLOYMENT.md 참고.
  experimental: { turbopackFileSystemCacheForBuild: false },
  cacheComponents: true,
  // PGlite는 WASM 파일을 런타임에 읽으므로 번들링하지 않는다.
  serverExternalPackages: ["@electric-sql/pglite"],
  partialPrefetching: true,
  // 공지와 SNS 글에 쓰는 짧은 주소 (이벤트 내용은 lib/events.ts)
  async redirects() {
    return [
      { source: "/christmas", destination: "/events/christmas", permanent: false },
      { source: "/christmas/credit", destination: "/events/christmas#reward", permanent: false },
      // 집행 중인 두 광고만 홈으로 보낸다. 일반 공유 링크와 홈 배너는 이벤트 상세로 간다.
      ...[
        { source: "x", campaign: "xmas26_card" },
        { source: "tiktok", campaign: "xmas26_carousel" },
      ].map(({ source, campaign }) => ({
        source: "/events/christmas-gift",
        has: [
          { type: "query" as const, key: "utm_source", value: source },
          { type: "query" as const, key: "utm_medium", value: "paid_social" },
          { type: "query" as const, key: "utm_campaign", value: campaign },
        ],
        destination: "/",
        permanent: false as const,
      })),
    ];
  },
  // 클릭재킹 방지 등 기본 보안 헤더 (결제창은 리다이렉트 방식이라 프레임 허용이 필요 없다).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // 관리자 히트맵이 같은 사이트 페이지를 iframe으로 띄울 때만 같은 출처 프레임을 허용한다(lib/analytics/shared.ts HEATMAP_PREVIEW_PARAM).
        source: "/:path*",
        has: [{ type: "query", key: "__heatmap" }],
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      },
      {
        // 공통 CSP보다 뒤에 두어 비공개 첨부에는 히트맵 예외도 적용하지 않는다.
        source: "/api/feedback/files/:id",
        headers: [
          { key: "Content-Security-Policy", value: "sandbox; default-src 'none'; frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

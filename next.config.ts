import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 같은 폴더에서 개발 서버를 따로 띄울 때 빌드 폴더를 분리할 수 있다 (기본 .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  // PGlite는 WASM 파일을 런타임에 읽으므로 번들링하지 않는다.
  serverExternalPackages: ["@electric-sql/pglite"],
  partialPrefetching: true,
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

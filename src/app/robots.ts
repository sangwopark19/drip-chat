import { PUBLIC_ORIGIN } from "@/lib/public-work";
import type { MetadataRoute } from "next";

/**
 * /robots.txt. 빌드 때 정적 파일로 만들어져 함수를 부르지 않는다.
 *
 * - `/tags?`: 태그 조합 주소(/tags?selected=…). 칩마다 다른 조합으로 이어져 주소가 사실상 끝이 없다.
 *   2026-10-29(areun.ai 연결)부터 GPTBot이 이 조합을 하루 11만 번 넘게 열어 운영 함수 호출의 99%를 차지했다.
 *   태그 하나짜리 대표 주소 /tags/[태그]와 /tags 자체는 그대로 열어 둔다.
 * - `/api/`, `/admin`: 페이지가 아니거나 관리자 전용.
 */
const DISALLOWED_PATHS = ["/tags?", "/api/", "/admin"];

export default function robots(): MetadataRoute.Robots {
  return {
    sitemap: `${PUBLIC_ORIGIN}/sitemap.xml`,
    rules: { userAgent: "*", allow: "/", disallow: DISALLOWED_PATHS },
  };
}

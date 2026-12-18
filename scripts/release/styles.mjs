import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

// 디렉터리를 검색하면 이전 빌드의 고아 CSS를 검증할 수 있다. Next가 실제로 연결한 파일만 읽는다.
export function stylesheetPaths(html) {
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  const paths = new Set();
  for (const [link] of head?.matchAll(/<link\b[^>]*>/gi) ?? []) {
    const attr = (key) => link.match(new RegExp(`\\s${key}=["']([^"']*)["']`, "i"))?.[1];
    if (attr("rel") !== "stylesheet") continue;
    const href = (attr("href") ?? "").replaceAll("&amp;", "&");
    // 외부 Pretendard 폰트에는 배포 보호 헤더를 보내지 않는다.
    if (!attr("data-precedence") && !href.startsWith("/_next/")) continue;
    if (!/^\/_next\/static\/(?:[\w-]+\/)*[\w.-]+\.css(?:\?[\w=&.-]+)?$/.test(href)) {
      throw new Error("예상하지 못한 Next 스타일시트 주소");
    }
    paths.add(href);
  }
  if (!paths.size) throw new Error("HTML에 연결된 Next 스타일시트가 없습니다.");
  return [...paths];
}

export function globalDigest(sheets) {
  // 폰트 전용 청크의 woff2 파일명은 Vercel과 로컬에서 달라진다.
  const globals = sheets.filter(css => css.includes("--header-height:"));
  if (globals.length !== 1) throw new Error("공통 CSS 파일을 하나로 식별할 수 없습니다.");
  const css = globals[0];
  const required = [
    "--catalog-gutter:", "--catalog-width:", "--poster-gap:", "--poster-radius:",
    ".catalog-width{", ".poster-grid{", ".poster-shelf{", ".poster-shelf>*{", "[data-app-header]",
  ];
  const missing = required.filter(rule => !css.includes(rule));
  if (missing.length) throw new Error(`공통 CSS 누락: ${missing.join(", ")}`);
  return createHash("sha256").update(css).digest("hex");
}

export async function readStyles(html, read) {
  const sheets = await Promise.all(stylesheetPaths(html).map(read));
  if (sheets.some(css => !css.trim() || css.trimStart().startsWith("<"))) {
    throw new Error("비어 있거나 HTML인 스타일시트");
  }
  return { sheets, digest: globalDigest(sheets) };
}

export async function localStyles(dir = process.env.NEXT_DIST_DIR || ".next") {
  const html = await readFile(join(dir, "server/app/index.html"), "utf8");
  return readStyles(html, path => readFile(join(dir, path.split("?")[0].slice("/_next/".length)), "utf8"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { digest } = await localStyles();
  console.log(`[styles] 빌드 공통 CSS sha256=${digest}`);
}

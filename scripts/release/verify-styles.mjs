import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { localStyles, readStyles } from "./styles.mjs";

const env = process.env;

async function vercel(path) {
  // 긴급 CLI 절차에서도 동일한 GET만 실행한다. 보호 설정을 만들거나 변경하지 않는다.
  if (!env.VERCEL_TOKEN) {
    if (env.GITHUB_ACTIONS) throw new Error("VERCEL_TOKEN이 없습니다.");
    return JSON.parse(execFileSync("vercel", ["api", path], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  }
  const res = await fetch("https://api.vercel.com" + path, {
    headers: { authorization: `Bearer ${env.VERCEL_TOKEN}` },
    redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Vercel 조회 실패 (HTTP ${res.status})`);
  return res.json();
}

export function deploymentOrigin(deployment, { id, projectId, orgId, sha }) {
  if (deployment.id !== id || deployment.projectId !== projectId || deployment.ownerId !== orgId ||
      deployment.target !== "production" || deployment.readyState !== "READY" ||
      deployment.meta?.githubCommitSha !== sha || !/^[a-z0-9-]+\.vercel\.app$/.test(deployment.url)) {
    throw new Error("지정한 커밋·프로젝트의 준비된 운영 빌드가 아닙니다.");
  }
  return `https://${deployment.url}`;
}

async function deploymentReader(id) {
  if (!/^dpl_[a-zA-Z0-9]+$/.test(id)) throw new Error("Vercel 배포 ID가 필요합니다.");
  const { projectId, orgId } = env.VERCEL_PROJECT_ID && env.VERCEL_TEAM_ID
    ? { projectId: env.VERCEL_PROJECT_ID, orgId: env.VERCEL_TEAM_ID }
    : JSON.parse(await readFile(".vercel/project.json", "utf8"));
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const deployment = await vercel(`/v13/deployments/${id}?teamId=${orgId}`);
  const origin = deploymentOrigin(deployment, { id, projectId, orgId, sha });
  const project = await vercel(`/v9/projects/${projectId}?teamId=${orgId}`);
  const key = Object.entries(project.protectionBypass ?? {}).find(([, value]) => value.scope === "automation-bypass")?.[0];
  if (!key) throw new Error("기존 Vercel 자동화용 보호 인증값을 조회할 수 없습니다.");
  return async (path, type) => {
    const res = await fetch(origin + path, {
      headers: { "x-vercel-protection-bypass": key },
      redirect: "error", signal: AbortSignal.timeout(30000),
    });
    if (res.status !== 200 || res.headers.get("content-type")?.split(";")[0] !== type) {
      throw new Error(`${path.split("?")[0]} 응답 오류 (HTTP ${res.status}, ${type} 필요)`);
    }
    return res.text();
  };
}

export async function checkDeployment(read, expected) {
  const files = new Map();
  for (const path of ["/", "/login"]) {
    const html = await read(path, "text/html");
    const { digest } = await readStyles(html, async href => {
      if (!files.has(href)) files.set(href, read(href, "text/css"));
      return files.get(href);
    });
    if (digest !== expected) {
      throw new Error(`${path} 공통 CSS 불일치: 기준=${expected}, 대기 빌드=${digest}`);
    }
    console.log(`[styles] ${path} 공통 CSS sha256=${digest}`);
  }
  return Promise.all(files.values());
}

// 로그인, 작품 수, DB 마이그레이션에 의존하지 않고 실제 CSS가 만드는 크기와 배치를 검사한다.
export async function checkLayout(sheets) {
  const browser = await chromium.launch({ channel: "chrome", env: { HOME: env.HOME, PATH: env.PATH } });
  try {
    for (const [width, columns, gap, cardWidth] of [[390, 2, 12, 150], [1440, 6, 16, 185]]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true });
      const cards = "<a></a>".repeat(8);
      await page.setContent(`<!doctype html><main class="catalog-width">
        <div class="poster-shelf">${cards}</div><div class="poster-grid">${cards}</div></main>`);
      for (const content of sheets) await page.addStyleTag({ content });
      const result = await page.evaluate(() => {
        const shelf = document.querySelector(".poster-shelf");
        const grid = document.querySelector(".poster-grid");
        return {
          display: getComputedStyle(shelf).display,
          card: shelf.firstElementChild.getBoundingClientRect().width,
          gap: getComputedStyle(shelf).columnGap,
          columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      console.log(`[styles] ${width}px ${JSON.stringify(result)}`);
      if (result.display !== "flex" || result.columns !== columns || result.gap !== `${gap}px` ||
          result.overflow || Math.abs(result.card - cardWidth) > 2) {
        throw new Error(`${width}px 표지 배치가 기준과 다릅니다.`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { digest, sheets } = await localStyles();
  console.log(`[styles] 독립 빌드 공통 CSS sha256=${digest}`);
  const id = process.argv[2];
  const styles = id === "--local" ? sheets : await checkDeployment(await deploymentReader(id), digest);
  await checkLayout(styles);
  console.log(`[styles] ${id} 검증 통과`);
}

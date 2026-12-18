import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { globalDigest, readStyles, stylesheetPaths } from "./styles.mjs";
import { checkDeployment, deploymentOrigin } from "./verify-styles.mjs";

const path = "/_next/static/immutable/chunks/global.css";
const head = (href = path) => `<head>
  <link rel="preload" href="/_next/static/unused.css" as="style">
  <link rel="stylesheet" href="https://cdn.example/pretendard.css">
  <link data-precedence="next" href="${href}" rel="stylesheet">
</head>`;
const css = `:root{--header-height:56px;--catalog-gutter:18px;--catalog-width:1192px;--poster-gap:12px;--poster-radius:10px}
[data-app-header] svg{}.catalog-width{}.poster-shelf{display:flex}.poster-shelf>*{flex:0 0 42.3%}.poster-grid{display:grid}`;

test("실제 head가 참조한 Next CSS만 읽고 외부 폰트·preload·본문 링크는 건너뛴다", () => {
  assert.deepEqual(stylesheetPaths(head(path + "?a=x&amp;b=y") + head("/_next/static/other.css")), [path + "?a=x&b=y"]);
  assert.throws(() => stylesheetPaths("<head></head>"), /스타일시트/);
  for (const url of ["https://external.example/a.css", "//other/a.css", "/_next/static/../a.css", "/api/file.css"]) {
    assert.throws(() => stylesheetPaths(head(url)), /주소/);
  }
});

test("HTML 오류, 빈 파일, 구 전역 CSS와 새 변수를 참조하는 유틸리티 혼합은 거부한다", async () => {
  for (const input of ["", "<html>Sign in</html>", ":root{--header-height:56px}.new{gap:var(--poster-gap)}"]) {
    await assert.rejects(readStyles(head(), () => input), /스타일시트|누락/);
  }
  assert.throws(() => globalDigest([css.replace(".poster-shelf>*", ".other")]), /누락/);
  assert.throws(() => globalDigest([css, css]), /식별/);
});

test("홈과 로그인 양쪽에서 같은 공통 CSS를 요구하고 폰트용 청크의 차이는 허용한다", async () => {
  const expected = globalDigest([css, "@font-face{src:url(a.woff2)}"]);
  const read = async url => url === path ? css : head();
  assert.deepEqual(await checkDeployment(read, expected), [css]);
  const other = "/_next/static/login.css";
  const changed = async url => {
    if (url === "/login") return head(other);
    if (url === other) return css.replace("12px", "24px");
    return read(url);
  };
  await assert.rejects(checkDeployment(changed, expected), /login 공통 CSS 불일치/);
  await assert.rejects(checkDeployment(async () => { throw new Error("HTTP 403"); }, expected), /403/);
});

test("보호 인증값은 검증한 프로젝트·커밋·운영 배포의 고유 호스트에서만 쓴다", () => {
  const expected = { id: "dpl_test", orgId: "team_a", projectId: "project", sha: "abc" };
  const metadata = {
    id: expected.id, ownerId: expected.orgId, projectId: expected.projectId, target: "production",
    meta: { githubCommitSha: "abc" }, readyState: "READY", url: "example-staged.vercel.app",
  };
  assert.equal(deploymentOrigin(metadata, expected), "https://example-staged.vercel.app");
  for (const delta of [
    { id: "dpl_other" }, { projectId: "other" }, { ownerId: "other" }, { target: "preview" },
    { readyState: "BUILDING" }, { meta: { githubCommitSha: "def" } }, { url: "example.vercel.app.attacker.test" },
  ]) assert.throws(() => deploymentOrigin({ ...metadata, ...delta }, expected));
});

test("CLI로 실행하면 빌드 산출물이 없을 때 두 검사 모두 실패한다", () => {
  for (const script of ["styles.mjs", "verify-styles.mjs"]) {
    const file = fileURLToPath(new URL(script, import.meta.url));
    const run = spawnSync(process.execPath, [file, "dpl_test"], {
      encoding: "utf8", env: { ...process.env, NEXT_DIST_DIR: file + ".missing" },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /ENOENT.*index\.html/);
  }
});

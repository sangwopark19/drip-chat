import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tagsHref } from "@/lib/discover";
import robots from "./robots";

/** RFC 9309 판정: 가장 길게 맞는 규칙이 이기고, 길이가 같으면 허용이 이긴다. 이 파일의 규칙에는 와일드카드가 없다. */
function allowedFor(userAgent: string, path: string) {
  const groups = [robots().rules].flat();
  const group = groups.find((g) => [g.userAgent].flat().includes(userAgent)) ?? groups.find((g) => [g.userAgent].flat().includes("*"));
  if (!group) return true;
  const rules = [
    ...[group.allow ?? []].flat().map((p) => ({ p, allow: true })),
    ...[group.disallow ?? []].flat().map((p) => ({ p, allow: false })),
  ];
  for (const r of rules) assert.ok(!/[*$]/.test(r.p), `와일드카드 규칙은 이 판정기로 확인할 수 없다: ${r.p}`);
  const hit = rules
    .filter((r) => path.startsWith(r.p))
    .sort((a, b) => b.p.length - a.p.length || Number(b.allow) - Number(a.allow))[0];
  return hit?.allow ?? true;
}

describe("robots.txt", () => {
  it("태그 조합 주소는 GPTBot을 포함한 모든 크롤러에 막는다", () => {
    for (const ua of ["*", "GPTBot", "Googlebot"]) {
      assert.equal(allowedFor(ua, tagsHref(["혐관"])), false);
      assert.equal(allowedFor(ua, tagsHref(["혐관", "집착", "순애"])), false);
      assert.equal(allowedFor(ua, tagsHref(["혐관"], "likes")), false);
    }
  });

  it("태그 대표 주소와 일반 페이지는 열어 둔다", () => {
    const tag = `/tags/${encodeURIComponent("혐관")}`;
    for (const path of ["/", "/tags", tagsHref([]), tag, `${tag}?sort=likes`, "/bl", "/character/abc", "/ranking"]) {
      assert.equal(allowedFor("GPTBot", path), true, path);
    }
  });

  it("API와 관리자 화면은 막는다", () => {
    assert.equal(allowedFor("*", "/api/collect"), false);
    assert.equal(allowedFor("*", "/admin"), false);
    assert.equal(allowedFor("*", "/admin/tags"), false);
  });
});

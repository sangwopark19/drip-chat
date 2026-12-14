import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeEntities,
  fillTemplateNumber,
  fillTemplateText,
  firstNumber,
  parseStatusTemplate,
  parseStyle,
  STATUS_TEMPLATE_LIMITS,
  styleKey,
  templateCommands,
  templateIssueText,
  templatePlaceholders,
  templateText,
  type StatusTemplateElement,
  type StatusTemplateNode,
} from "@/lib/status-template";

/*
 * 고정 상태창 HTML 디자인 정리 (lib/status-template.ts).
 * 보안 경계: 허용한 태그·속성·스타일만 남고, 스크립트·링크·입력칸·외부 요청이 될 것은 모두 빠지는지 본다.
 */

const parse = (html: string) => parseStatusTemplate(html).nodes;
const el = (node: StatusTemplateNode | undefined) => node as StatusTemplateElement;
/** 트리 전체를 JSON으로 (어디에도 위험한 글자가 남지 않았는지 볼 때) */
const dump = (html: string) => JSON.stringify(parse(html));

describe("태그 거르기", () => {
  it("허용한 태그는 남기고 문단·제목·구획은 div로 그린다", () => {
    const nodes = parse("<div><b>굵게</b><p>문단</p><h2>제목</h2><section>구획</section></div>");
    const div = el(nodes[0]);
    assert.equal(div.t, "div");
    assert.deepEqual(
      div.c?.map((c) => el(c).t),
      ["b", "div", "div", "div"],
    );
  });

  it("script·style·iframe·svg·textarea는 내용째 버린다", () => {
    const json = dump(
      '<div>a<script>alert(1)</script>b<style>body{display:none}</style>c<iframe src="https://evil"></iframe>d<svg><script>x()</script></svg>e<textarea>비밀</textarea>f</div>',
    );
    assert.ok(!/alert|display:none|evil|x\(\)|비밀/.test(json), json);
    assert.equal(templateText(parse("<div>a<script>alert(1)</script>b</div>")), "ab");
  });

  it("img·input·link·meta는 버리고, a·form·label·font는 껍데기만 버리고 글은 남긴다", () => {
    const { nodes, issues } = parseStatusTemplate(
      '<div><img src="https://evil/x.png" onerror="alert(1)"><input type="password"><a href="javascript:alert(1)">링크 글</a><form action="https://evil"><label>이름</label></form><font color=red>빨강</font></div>',
    );
    const json = JSON.stringify(nodes);
    assert.ok(!/evil|javascript|onerror|password|href/.test(json), json);
    assert.equal(templateText(nodes), "링크 글이름빨강");
    assert.deepEqual(
      issues.filter((i) => i.kind === "tag").map((i) => (i.kind === "tag" ? i.name : "")),
      ["img", "input", "a", "form", "label", "font"],
    );
  });

  it("닫는 태그 짝이 맞지 않거나 대소문자가 섞여도 스크립트가 새지 않는다", () => {
    const json = dump("<SCRIPT>alert(1)</script><scr<script>ipt>alert(2)</script><ScRiPt\n>alert(3)</sCrIpT >끝");
    assert.ok(!/alert\(1\)|alert\(3\)/.test(json), json);
    assert.ok(!json.includes("<script"), json);
  });

  it("닫지 않은 script는 끝까지 버린다", () => {
    assert.equal(templateText(parse("앞<script>alert(1)<div>뒤</div>")), "앞");
  });

  it("주석·선언은 버린다", () => {
    assert.equal(templateText(parse("<!DOCTYPE html><!-- <script>alert(1)</script> -->글<?xml x?>")), "글");
  });

  it("버튼 안 버튼은 껍데기를 버린다", () => {
    const { nodes, issues } = parseStatusTemplate('<button data-command="a">바깥<button data-command="b">안</button></button>');
    const button = el(nodes[0]);
    assert.equal(button.t, "button");
    assert.deepEqual(button.c, ["바깥안"]);
    assert.ok(issues.some((i) => i.kind === "nested-button"));
  });

  it("표 안에 바로 쓴 tr은 tbody로 감싸고, 표 구조 사이 공백 글은 버린다", () => {
    const table = el(parse("<table>\n  <tr>\n    <td>1</td><td>2</td>\n  </tr>\n</table>")[0]);
    assert.equal(table.t, "table");
    assert.equal(table.c?.length, 1);
    const body = el(table.c?.[0]);
    assert.equal(body.t, "tbody");
    const row = el(body.c?.[0]);
    assert.equal(row.t, "tr");
    assert.deepEqual(
      row.c?.map((c) => el(c).t),
      ["td", "td"],
    );
  });

  it("닫지 않고 이어 쓴 li·td는 앞의 것을 닫는다", () => {
    const list = el(parse("<ul><li>가<li>나</ul>")[0]);
    assert.deepEqual(
      list.c?.map((c) => el(c).c),
      [["가"], ["나"]],
    );
    const row = el(el(el(parse("<table><tr><td>1<td>2</table>")[0]).c?.[0]).c?.[0]);
    assert.equal(row.c?.length, 2);
  });

  it("요소 수·깊이·글자 수 한도를 넘는 몫은 읽지 않는다", () => {
    const many = "<span>x</span>".repeat(STATUS_TEMPLATE_LIMITS.nodes);
    const wide = parseStatusTemplate(many);
    assert.ok(wide.issues.some((i) => i.kind === "limit" && i.name === "nodes"));
    const deep = parseStatusTemplate(`${"<div>".repeat(40)}깊음${"</div>".repeat(40)}`);
    assert.ok(deep.issues.some((i) => i.kind === "limit" && i.name === "depth"));
    assert.equal(templateText(deep.nodes), "깊음");
    const long = parseStatusTemplate(`<div>${"가".repeat(STATUS_TEMPLATE_LIMITS.chars + 100)}</div>`);
    assert.equal(templateText(long.nodes, Infinity).length, STATUS_TEMPLATE_LIMITS.chars - "<div>".length);
  });
});

describe("속성 거르기", () => {
  it("on…·class·id·href·src는 버리고 style·title·aria-label·data-tab만 남긴다", () => {
    const { nodes, issues } = parseStatusTemplate(
      '<div onclick="alert(1)" class="fixed inset-0" id="x" href="https://evil" title="제목" aria-label="라벨" data-tab="오늘" style="color:red">글</div>',
    );
    const div = el(nodes[0]);
    assert.deepEqual(div.a, { title: "제목", label: "라벨", tab: "오늘", style: [["color", "red"]] });
    const attrs = issues.filter((i) => i.kind === "attr").map((i) => (i.kind === "attr" ? i.name : ""));
    assert.deepEqual(attrs, ["onclick", "class", "id", "href"]);
  });

  it("data-command는 버튼에서만 읽고 앞의 /와 띄어쓰기를 뗀다", () => {
    const nodes = parse('<button data-command="/기록 확인">기록</button><div data-command="x">글</div>');
    assert.equal(el(nodes[0]).a?.command, "기록확인");
    assert.equal(el(nodes[1]).a, undefined);
    assert.deepEqual(templateCommands(nodes), ["기록확인"]);
  });

  it("meter·progress는 숫자나 {{…}}만 받는다", () => {
    const meter = el(parse('<meter min="0" max="100" value="{{호감도}}" low="javascript:1"></meter>')[0]);
    assert.deepEqual(meter.a, { min: "0", max: "100", value: "{{호감도}}" });
  });

  it("details의 open, td의 colspan(1~20)만 읽는다", () => {
    const details = el(parse("<details open><summary>열기</summary>내용</details>")[0]);
    assert.deepEqual(details.a, { open: true });
    const td = el(el(el(el(parse('<table><tr><td colspan="3" rowspan="99">x</td></tr></table>')[0]).c?.[0]).c?.[0]).c?.[0]);
    assert.deepEqual(td.a, { colSpan: 3 });
  });

  it("따옴표 없는 값·작은따옴표·> 가 든 값도 읽는다", () => {
    const div = el(parse(`<div title='a > b' style=color:blue>글</div>`)[0]);
    assert.deepEqual(div.a, { title: "a > b", style: [["color", "blue"]] });
  });
});

describe("스타일 거르기", () => {
  const style = (raw: string) => {
    const dropped: string[] = [];
    return { kept: parseStyle(raw, (name) => dropped.push(name)), dropped };
  };

  it("허용한 속성만 남기고 !important는 뗀다", () => {
    assert.deepEqual(style("color: #fff; behavior: x; -moz-binding: y; padding: 4px 8px !important").kept, [
      ["color", "#fff"],
      ["padding", "4px 8px"],
    ]);
  });

  it("외부 요청이 될 값(url·image-set·문자 참조로 숨긴 url·이스케이프·주석)은 버린다", () => {
    for (const value of [
      "background: url(https://evil/x)",
      "background-image: image-set('a.png' 1x)",
      "background:-webkit-image-set(url(a) 1x)",
      "background: u\\72l(https://evil)",
      "background: &#117;rl(https://evil)",
      "background: ur/**/l(x)",
      "list-style: url(x)",
      "cursor: url(x), auto",
      "filter: url(#x)",
      "width: expression(alert(1))",
      "color: red; } body { display: none",
    ]) {
      const { kept } = style(value);
      assert.ok(!kept.some(([, v]) => /url|image|expression|\\|\}/i.test(v)), `${value} → ${JSON.stringify(kept)}`);
    }
  });

  it("position은 static·relative·absolute만, display는 정한 값만", () => {
    assert.deepEqual(style("position: fixed").kept, []);
    assert.deepEqual(style("position: sticky").kept, []);
    assert.deepEqual(style("position: absolute; inset: 0").kept, [
      ["position", "absolute"],
      ["inset", "0"],
    ]);
    assert.deepEqual(style("display: flex").kept, [["display", "flex"]]);
    assert.deepEqual(style("display: -moz-stack").kept, []);
  });

  it("그라데이션·사용자 정의 속성·var()는 쓸 수 있다", () => {
    assert.deepEqual(style("background: linear-gradient(90deg, #f00, #00f); --accent: #b85c38; color: var(--accent)").kept, [
      ["background", "linear-gradient(90deg, #f00, #00f)"],
      ["--accent", "#b85c38"],
      ["color", "var(--accent)"],
    ]);
  });

  it("값 속 {{…}}는 그대로 두고 0으로 바꿔 검사한다", () => {
    assert.deepEqual(style("width: {{호감도}}%").kept, [["width", "{{호감도}}%"]]);
  });

  it("React style 키로 바꾼다", () => {
    assert.equal(styleKey("background-color"), "backgroundColor");
    assert.equal(styleKey("-webkit-line-clamp"), "WebkitLineClamp");
    assert.equal(styleKey("--accent"), "--accent");
  });
});

describe("값 채우기", () => {
  const values: Record<string, string> = { 호감도: "35 (조금 가까워짐)", 장소: "학생회관", 빈값: "" };
  const lookup = (name: string) => values[name];

  it("글 자리는 값 그대로, 없는 이름은 기본값 또는 빈 글", () => {
    assert.equal(fillTemplateText("{{장소}}에서 · {{ 호감도 }} · {{빈값|미정}} · {{모름}}!", lookup), "학생회관에서 · 35 (조금 가까워짐) · 미정 · !");
  });

  it("숫자 자리는 값의 첫 숫자, 없으면 기본값의 숫자, 그것도 없으면 0", () => {
    assert.equal(fillTemplateNumber("{{호감도}}%", lookup), "35%");
    assert.equal(fillTemplateNumber("{{장소|10}}%", lookup), "10%");
    assert.equal(fillTemplateNumber("{{모름}}%", lookup), "0%");
    assert.equal(firstNumber("1,250원"), 1250);
    assert.equal(firstNumber("-3도"), -3);
    assert.equal(firstNumber("9".repeat(30)), 1_000_000);
  });

  it("값에 든 HTML은 글자 그대로다 (트리를 다시 읽지 않는다)", () => {
    const evil = (name: string) => (name === "x" ? '<img src=x onerror="alert(1)">' : undefined);
    assert.equal(fillTemplateText("{{x}}", evil), '<img src=x onerror="alert(1)">');
    // 숫자 자리에는 값의 첫 숫자만 들어간다 (alert(1)의 1).
    assert.equal(fillTemplateNumber("width:{{x}}px", evil), "width:1px");
  });

  it("쓴 {{이름}}들을 모은다 (char·user 제외)", () => {
    const nodes = parse('<div title="{{장소}}" style="width:{{호감도}}%">{{char}}·{{user}}·{{장소}}<meter value="{{체력}}"></meter></div>');
    assert.deepEqual(templatePlaceholders(nodes), ["호감도", "장소", "체력"]);
  });
});

describe("문자 참조", () => {
  it("이름·숫자 참조를 글자로, 위험한 코드 포인트는 대체 문자로", () => {
    assert.equal(decodeEntities("&lt;b&gt; &amp; &quot;x&quot; &#9829; &#x2605; &nbsp;"), '<b> & "x" ♥ ★  ');
    assert.equal(decodeEntities("&#0;&#x110000;&#xD800;"), "���");
    assert.equal(decodeEntities("&unknown;"), "&unknown;");
  });

  it("글 속 &lt;script&gt;는 글자로 남는다 (태그가 되지 않는다)", () => {
    const nodes = parse("&lt;script&gt;alert(1)&lt;/script&gt;");
    assert.deepEqual(nodes, ["<script>alert(1)</script>"]);
  });
});

describe("카미챗 HTML 프로 모드 코드", () => {
  it("style 속성만 쓴 카드는 모양 그대로 읽는다", () => {
    const html = `<div style="max-width:440px;margin:0 auto;border:1px solid #e0cdb8;border-radius:12px;overflow:hidden;background:#fdf8f0;color:#3a2418;line-height:1.6;word-break:keep-all">
<div style="background:#7a3b2e;color:#fff6ec;padding:9px 14px;border-bottom:3px double #e9c9a0">
<div style="font-size:11px;letter-spacing:.2em">GREEK ROW BULLETIN · 학생처 게시판</div>
<div style="font-size:18px;font-weight:700">행사일정</div>
</div>
<details><summary style="padding:10px 14px;font-weight:700">결과 펼치기 · 접기</summary><div style="padding:0 14px 10px">{{행사}}</div></details>
</div>`;
    const { nodes, issues } = parseStatusTemplate(html);
    assert.deepEqual(issues, []);
    const card = el(nodes[0]);
    assert.equal(card.a?.style?.length, 9);
    assert.match(templateText(nodes), /GREEK ROW BULLETIN · 학생처 게시판\n행사일정\n결과 펼치기 · 접기/);
  });
});

describe("정리 알림 문구", () => {
  it("속성은 되지만 값이 막혀 뺀 스타일은 값 때문이라고 알린다", () => {
    const { issues } = parseStatusTemplate('<div style="background:url(https://x.example/a.png);color:red;position:fixed;float:left">x</div>');
    assert.deepEqual(issues, [
      { kind: "style-value", name: "background" },
      { kind: "style", name: "position: fixed" },
      { kind: "style", name: "float" },
    ]);
    assert.match(templateIssueText(issues[0]), /background의 값에 url\(\)/);
    assert.equal(templateIssueText(issues[2]), "스타일 float은(는) 쓸 수 없어서 뺐어요");
  });
});

describe("객체 기본 키 이름", () => {
  it("<constructor>·<toString> 같은 태그 이름도 멈추지 않고 껍데기만 버린다", () => {
    for (const name of ["constructor", "toString", "hasOwnProperty", "valueOf"]) {
      const { nodes, issues } = parseStatusTemplate(`<div><${name}>글</${name}><li>항목</li></div>`);
      assert.deepEqual(nodes, [{ t: "div", c: ["글", { t: "li", c: ["항목"] }] }], name);
      assert.ok(issues.some((i) => i.kind === "tag" && i.name === name.toLowerCase()), name);
    }
  });

  it("&constructor; 같은 문자 참조는 그대로 둔다", () => {
    assert.equal(decodeEntities("&constructor; &toString; &amp;"), "&constructor; &toString; &");
  });
});

describe("심사용 글 (templateText)", () => {
  it("기본은 자르지 않아 숨긴 덩어리 뒤의 글도 들어간다", () => {
    const filler = `<div style="display:none">${"가".repeat(5_000)}</div>`;
    const { nodes } = parseStatusTemplate(`${filler}<div>뒤에 숨긴 문제 글</div>`);
    const text = templateText(nodes);
    assert.ok(text.endsWith("뒤에 숨긴 문제 글"), text.slice(-30));
    assert.equal(templateText(nodes, 10), "가".repeat(10));
  });

  it("aria-label도 넣는다", () => {
    assert.equal(templateText(parseStatusTemplate('<span aria-label="보조기기 글">보이는 글</span>').nodes), "보조기기 글 보이는 글");
  });
});

describe("상태창 안에서만 재생하는 움직임", () => {
  const frames = "@keyframes float { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-4px); opacity: .65 } }";
  const badge = '<span style="color:red;animation:float 2s ease-in-out infinite alternate">별</span>';
  it("이름을 템플릿 안에서만 찾아 숫자와 허용된 동작으로 변환한다", () => {
    const { nodes, issues } = parseStatusTemplate(badge + "<style>" + frames + "</style>");
    assert.deepEqual(issues, []);
    assert.deepEqual(el(nodes[0]).a, {
      style: [["color", "red"]],
      motion: {
        duration: 2000, easing: "ease-in-out", iterations: "infinite", direction: "alternate",
        frames: [{ offset: 0, transform: "translateY(0px)" }, { offset: 0.5, opacity: 0.65, transform: "translateY(-4px)" }, { offset: 1, transform: "translateY(0px)" }],
      },
    });
    assert.equal(templateText(nodes), "별");
    assert.deepEqual(el(parse(badge)[0]).a, { style: [["color", "red"]] });
  });

  it("일반 선택자·외부 주소·변수·위치·큰 이동·미완성 정의를 허용하지 않는다", () => {
    for (const css of [
      frames + " body{color:red}", "@import 'evil';" + frames, frames + frames, frames.slice(0, -1),
      ...["color:red", "background:url(https://evil)", "opacity:var(--x)", "opacity:{{숫자}}", "position:fixed", "transform:translateY(-99px)", "transform:scale(10)", "opacity:.4!important"].map((value) => frames.replace("opacity: .65", value)),
    ]) {
      const { nodes, issues } = parseStatusTemplate("<style>" + css + "</style>" + badge);
      assert.deepEqual(el(nodes[0]).a, { style: [["color", "red"]] }, css);
      assert.ok(issues.some((i) => i.kind === "motion"));
    }
  });

  it("시간·간격·반복·대상 수 제한과 기존 탭·버튼 허용 목록을 같이 지킨다", () => {
    const style = "<style>" + frames + "</style>";
    for (const animation of ["float .1s", "float 31s", "float 2s 11", "float 2s, float 2s", "spin 2s", "float 2s var(--x)", "float {{시간}}s"]) {
      assert.equal(el(parse(style + '<div style="animation:' + animation + '">별</div>')[0]).a?.motion, undefined);
    }
    assert.equal(el(parse(style.replace("50%", "99%") + badge)[0]).a?.motion, undefined);
    const { nodes, issues } = parseStatusTemplate(style + badge.repeat(13) + '<button data-tab="탭" data-command="기록" onclick="evil()">보기</button>');
    assert.equal(nodes.filter((n) => el(n).a?.motion).length, 12);
    assert.ok(issues.some((i) => i.kind === "motion"));
    assert.deepEqual(el(nodes.at(-1)).a, { tab: "탭", command: "기록" });
  });
});

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import {
  allowedImageUrl,
  bodyImageOptions,
  collectImages,
  imageAssets,
  MULTI_IMAGE_MAX,
  NO_BODY_IMAGES,
  parseMarkdown,
  plainText,
  shownAssetIds,
  type BodyImages,
  type MdBlock,
  type MdInline,
} from "./chat-markdown";

const IMAGES: CharacterImage[] = [
  { id: "cover", url: "/seed/c/cover.webp", emotion: "표지" },
  { id: "smile", url: "/files/u/1/smile.webp", emotion: "웃음", code: "smile" },
  { id: "angry", url: "/files/u/1/angry.webp", emotion: "화남", code: "Angry_01" },
  { id: "secret", url: "/files/u/1/secret.webp", emotion: "비밀", code: "비밀1", hidden: true },
  { id: "plain", url: "/files/u/1/plain.webp", emotion: "기본" },
];
const PREFIXES = ["/files/", "/seed/", "https://cdn.example.com/storage/v1/object/public/uploads/"];
const images = (max = MULTI_IMAGE_MAX, list = IMAGES): BodyImages => ({ assets: imageAssets(list), allowedPrefixes: PREFIXES, max });

/** 인라인 노드를 사람이 읽기 쉬운 문자열로 (모양 확인용) */
function show(nodes: readonly MdInline[]): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case "text":
          return n.text;
        case "code":
          return `<code>${n.text}</code>`;
        case "image":
          return `<img ${n.assetId ?? n.src}>`;
        default:
          return `<${n.type}>${show(n.children)}</${n.type}>`;
      }
    })
    .join("");
}

function paragraph(text: string, opts = {}) {
  const blocks = parseMarkdown(text, opts);
  assert.equal(blocks.length, 1, JSON.stringify(blocks));
  const [block] = blocks;
  assert.equal(block.type, "paragraph");
  return show((block as Extract<MdBlock, { type: "paragraph" }>).children);
}

describe("인라인: 지문·대사·굵게", () => {
  test("기존 규칙: *지문* 은 지문, \"대사\" 는 대사", () => {
    assert.equal(paragraph('*고개를 든다.* "왔네?"'), '<narration>고개를 든다.</narration> <dialogue>"왔네?"</dialogue>');
  });

  test("**굵게** 는 지문이 아니라 굵게", () => {
    assert.equal(paragraph("**INFO** 상태"), "<strong>INFO</strong> 상태");
  });

  test("지문 안의 **굵게**", () => {
    assert.equal(paragraph("*그녀가 **크게** 웃는다*"), "<narration>그녀가 <strong>크게</strong> 웃는다</narration>");
  });

  test("굵은 대사와 대사 안 굵게", () => {
    assert.equal(paragraph('**"멈춰!"**'), '<strong><dialogue>"멈춰!"</dialogue></strong>');
    assert.equal(paragraph('"정말 **싫어**"'), '<dialogue>"정말 <strong>싫어</strong>"</dialogue>');
  });

  test("***굵은 지문***", () => {
    assert.equal(paragraph("***쾅!***"), "<strong><narration>쾅!</narration></strong>");
  });

  test("대사 따옴표: “…” 「…」 『…』", () => {
    assert.equal(paragraph("“좋아.” 「정말?」 『그래.』"), "<dialogue>“좋아.”</dialogue> <dialogue>「정말?」</dialogue> <dialogue>『그래.』</dialogue>");
    assert.equal(paragraph("「그가 『안녕』이라 했어」"), "<dialogue>「그가 『안녕』이라 했어」</dialogue>");
    assert.equal(paragraph("「안녕"), "<dialogue>「안녕</dialogue>");
  });

  test("지문 안 따옴표는 지문 모양을 유지한다", () => {
    assert.equal(paragraph('*그가 "안녕"이라 말했다*'), '<narration>그가 "안녕"이라 말했다</narration>');
  });

  test("스트리밍 중 닫히지 않은 지문·대사·굵게는 줄 끝까지", () => {
    assert.equal(paragraph("*고개를"), "<narration>고개를</narration>");
    assert.equal(paragraph('"안녕'), '<dialogue>"안녕</dialogue>');
    assert.equal(paragraph("**호감"), "<strong>호감</strong>");
  });

  test("지문은 줄을 넘지 않는다 (기존 규칙과 같음)", () => {
    assert.equal(paragraph("*첫 줄\n둘째 줄*"), "<narration>첫 줄</narration>\n둘째 줄*");
  });

  test("홀로 있는 별표·이스케이프", () => {
    assert.equal(paragraph("별점 5*"), "별점 5*");
    assert.equal(paragraph("\\*별표\\* 그대로"), "*별표* 그대로");
  });

  test("인라인 코드", () => {
    assert.equal(paragraph("값은 `a*b` 이다"), "값은 <code>a*b</code> 이다");
    assert.equal(paragraph("``a`b``"), "<code>a`b</code>");
  });

  test("HTML은 글자 그대로 남는다", () => {
    assert.equal(paragraph('<img src=x onerror="alert(1)">'), '<img src=x onerror=<dialogue>"alert(1)"</dialogue>>');
    assert.equal(paragraph("<script>alert(1)</script>", { images: images() }), "<script>alert(1)</script>");
  });

  test("답변의 <br>은 줄바꿈", () => {
    assert.equal(paragraph("하나<br>둘<BR/>셋", { images: images() }), "하나\n둘\n셋");
  });
});

describe("블록", () => {
  test("빈 줄로 문단을 나누고 한 줄 바꿈은 유지한다", () => {
    const blocks = parseMarkdown("첫 줄\n둘째 줄\n\n새 문단");
    assert.deepEqual(
      blocks.map((b) => b.type),
      ["paragraph", "paragraph"],
    );
  });

  test("구분선", () => {
    for (const line of ["---", "***", "___", "- - -", "* * *"]) {
      assert.deepEqual(parseMarkdown(`위\n${line}\n아래`).map((b) => b.type), ["paragraph", "hr", "paragraph"], line);
    }
    // 상자 그리기 문자는 구분선이 아니다
    assert.deepEqual(parseMarkdown("────────").map((b) => b.type), ["paragraph"]);
  });

  test("표", () => {
    const [table] = parseMarkdown("| 항목 | 값 |\n|:---|---:|\n| 호감도 | **80** |\n| 장소 | 옥상 |");
    assert.equal(table.type, "table");
    if (table.type !== "table") return;
    assert.deepEqual(table.align, ["left", "right"]);
    assert.deepEqual(table.head.map(show), ["항목", "값"]);
    assert.deepEqual(table.rows.map((r) => r.map(show)), [
      ["호감도", "<strong>80</strong>"],
      ["장소", "옥상"],
    ]);
  });

  test("한 칸 표(INFO 상태창)와 칸 수 맞추기", () => {
    const [table] = parseMarkdown("| INFO |\n|---|\n| 시간: 밤 | 남는 칸 |\n| 장소\\|옥상 |");
    assert.equal(table.type, "table");
    if (table.type !== "table") return;
    assert.deepEqual(table.rows.map((r) => r.map(show)), [["시간: 밤"], ["장소|옥상"]]);
  });

  test("구분줄 칸 수가 다르면 표가 아니다", () => {
    assert.deepEqual(parseMarkdown("그는 | 를 썼다\n---").map((b) => b.type), ["paragraph", "hr"]);
    assert.deepEqual(parseMarkdown("| a | b |").map((b) => b.type), ["paragraph"]);
  });

  test("표 뒤 문단", () => {
    assert.deepEqual(parseMarkdown("| a |\n|---|\n| 1 |\n\n끝").map((b) => b.type), ["table", "paragraph"]);
  });

  test("인용 (안의 블록까지)", () => {
    const [quote] = parseMarkdown("> **알림**\n> 호감도가 올랐다\n>\n> ---");
    assert.equal(quote.type, "quote");
    if (quote.type !== "quote") return;
    assert.deepEqual(quote.children.map((b) => b.type), ["paragraph", "hr"]);
  });

  test(">_< 같은 이모티콘은 인용이 아니다", () => {
    assert.deepEqual(parseMarkdown(">_< 미안해").map((b) => b.type), ["paragraph"]);
  });

  test("코드 블록은 안을 해석하지 않고, 닫히기 전에도 코드다", () => {
    assert.deepEqual(parseMarkdown("```\n**굵게 아님**\n| a |\n```\n뒤"), [
      { type: "code", text: "**굵게 아님**\n| a |" },
      { type: "paragraph", children: [{ type: "text", text: "뒤" }] },
    ]);
    assert.deepEqual(parseMarkdown("```info\n[상태]"), [{ type: "code", text: "[상태]" }]);
  });

  test("제목", () => {
    const [h] = parseMarkdown("## 📍 현재 상태 ##");
    assert.deepEqual(h, { type: "heading", level: 2, children: [{ type: "text", text: "📍 현재 상태" }] });
    // 해시태그는 제목이 아니다
    assert.deepEqual(parseMarkdown("#태그").map((b) => b.type), ["paragraph"]);
  });
});

describe("이미지 코드", () => {
  test("img:코드와 img:[코드]를 에셋으로 바꾼다 (대소문자 무시)", () => {
    assert.equal(paragraph("img:smile", { images: images() }), "<img smile>");
    assert.equal(paragraph("앞 img:[angry_01] 뒤", { images: images() }), "앞 <img angry> 뒤");
    assert.equal(paragraph("IMG:SMILE", { images: images() }), "<img smile>");
  });

  test("한글 코드, 코드 뒤에 붙은 글자", () => {
    assert.equal(paragraph("img:비밀1", { images: images() }), "<img secret>");
    assert.equal(paragraph("img:smile그녀가 웃었다", { images: images() }), "<img smile>그녀가 웃었다");
  });

  test("모르는 코드·코드 없는 에셋은 숨긴다", () => {
    assert.equal(paragraph("img:plain 끝", { images: images() }), " 끝");
    assert.equal(paragraph("img:[없는코드]끝", { images: images() }), "끝");
  });

  test("단어 중간의 img: 는 코드가 아니다", () => {
    assert.equal(paragraph("myimg:smile", { images: images() }), "myimg:smile");
  });

  test("![](img:코드) 도 에셋", () => {
    assert.equal(paragraph("![웃는 얼굴](img:smile)", { images: images() }), "<img smile>");
  });

  test("사용자 메시지(이미지 설정 없음)는 글자 그대로", () => {
    assert.equal(paragraph("img:smile ![](/files/a.png) [링크](https://x.com)"), "img:smile ![](/files/a.png) [링크](https://x.com)");
  });

  test("멀티 이미지를 끄면 첫 이미지만", () => {
    const text = "img:smile\n\n중간\n\nimg:angry_01\n\n![](/files/u/2/x.png)";
    assert.equal(collectImages(parseMarkdown(text, { images: images(1) })).length, 1);
    assert.equal(collectImages(parseMarkdown(text, { images: images() })).length, 3);
    assert.equal(collectImages(parseMarkdown(text, { images: images(0) })).length, 0);
  });

  test("숨긴 이미지는 장수에 세지 않는다", () => {
    const blocks = parseMarkdown("img:없음\n![](https://evil.example/a.png)\nimg:angry_01", { images: images(1) });
    assert.deepEqual(collectImages(blocks).map((i) => i.assetId), ["angry"]);
  });

  test("본문을 나눠 읽어도 장수를 이어서 센다 (장면 이미지 자리)", () => {
    const state = { images: 0 };
    const before = parseMarkdown("img:smile", { images: images(1) }, state);
    const after = parseMarkdown("img:angry_01", { images: images(1) }, state);
    assert.equal(collectImages(before).length, 1);
    assert.equal(collectImages(after).length, 0);
  });

  test("스트리밍 중 덜 온 이미지 문법은 보이지 않는다", () => {
    assert.equal(paragraph("앞 ![설명](/files/u/1/sm", { images: images() }), "앞 ");
    assert.equal(paragraph("앞 ![설", { images: images() }), "앞 ");
    assert.equal(paragraph("앞 img:[비", { images: images() }), "앞 ");
    assert.equal(paragraph("앞 img:", { images: images() }), "앞 ");
  });

  test("표·인용 안의 이미지", () => {
    const blocks = parseMarkdown("> img:smile\n\n| 사진 |\n|---|\n| img:angry_01 |", { images: images() });
    assert.deepEqual(collectImages(blocks).map((i) => i.assetId), ["smile", "angry"]);
  });

  test("이미지 줄 앞뒤와 숨긴 이미지 줄은 빈 줄로 남지 않는다", () => {
    assert.equal(
      paragraph("![](https://evil.example/a.gif)\n대사 앞\nimg:smile\n대사 뒤\nimg:없음", { images: images() }),
      "대사 앞<img smile>대사 뒤",
    );
    // 이미지 문법을 쓰지 않는 사용자 메시지는 줄을 그대로 둔다
    assert.equal(paragraph("img:smile\n둘째 줄"), "img:smile\n둘째 줄");
  });

  test("링크는 글자만 남긴다", () => {
    assert.equal(paragraph("[여기](https://phish.example) 클릭", { images: images() }), "여기 클릭");
  });
});

describe("![](주소) 허용 목록", () => {
  test("허용된 주소만 보여 준다", () => {
    const shown = (src: string) => collectImages(parseMarkdown(`![a](${src})`, { images: images() }))[0]?.src ?? null;
    assert.equal(shown("/files/u/9/a.png"), "/files/u/9/a.png");
    assert.equal(shown("/seed/characters/x/cover.webp"), "/seed/characters/x/cover.webp");
    assert.equal(
      shown("https://cdn.example.com/storage/v1/object/public/uploads/u/1/a.png"),
      "https://cdn.example.com/storage/v1/object/public/uploads/u/1/a.png",
    );
    assert.equal(shown("https://evil.example/track.gif"), null);
    assert.equal(shown("http://cdn.example.com/storage/v1/object/public/uploads/u/1/a.png"), null);
  });

  test("에셋 주소는 허용 목록과 관계없이 보여 준다", () => {
    const list: CharacterImage[] = [{ id: "ext", url: "https://assets.example/a.png", emotion: "기본", code: "a" }];
    const blocks = parseMarkdown("![](https://assets.example/a.png)", { images: images(MULTI_IMAGE_MAX, list) });
    assert.deepEqual(collectImages(blocks).map((i) => i.assetId), ["ext"]);
  });

  test("경로 우회·다른 스킴·자격 증명은 막는다", () => {
    const cases = [
      "/files/../api/chat",
      "/files/%2e%2e/api/chat",
      "//evil.example/files/a.png",
      "/api/random",
      "files/a.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "https://cdn.example.com/storage/v1/object/public/uploads/../../private/a.png",
      "https://cdn.example.com.evil.example/storage/v1/object/public/uploads/a.png",
      "https://user:pw@cdn.example.com/storage/v1/object/public/uploads/a.png",
      "/files/a.png\\..\\..\\api",
    ];
    for (const src of cases) assert.equal(allowedImageUrl(src, PREFIXES), null, src);
  });
});

describe("도우미", () => {
  test("bodyImageOptions: 채팅 이미지·멀티 이미지", () => {
    assert.equal(bodyImageOptions(IMAGES, PREFIXES, { imagesEnabled: false, multiImage: true }).max, 0);
    assert.equal(bodyImageOptions(IMAGES, PREFIXES, { imagesEnabled: true, multiImage: false }).max, 1);
    assert.equal(bodyImageOptions(IMAGES, PREFIXES, { imagesEnabled: true, multiImage: true }).max, MULTI_IMAGE_MAX);
    assert.deepEqual(imageAssets(IMAGES).map((a) => a.code), ["smile", "Angry_01", "비밀1"]);
  });

  test("shownAssetIds: 보여 줄 에셋만, 중복 없이", () => {
    const text = "img:비밀1 img:smile img:비밀1";
    assert.deepEqual(shownAssetIds(text, images()), ["secret", "smile"]);
    assert.deepEqual(shownAssetIds(text, images(1)), ["secret"]);
  });

  test("plainText: 기호와 이미지를 걷어낸다", () => {
    assert.equal(
      plainText('*웃는다* **"안녕"**\nimg:smile\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---\n\n> 인용'),
      '웃는다 "안녕"\n\na b\n1 2\n\n인용',
    );
    assert.equal(plainText("img:smile"), "");
  });

  test("NO_BODY_IMAGES는 이미지를 모두 숨긴다", () => {
    assert.equal(paragraph("앞 img:smile 뒤 ![](/files/a.png)", { images: NO_BODY_IMAGES }), "앞  뒤 ");
  });
});

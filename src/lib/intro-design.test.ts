import assert from "node:assert/strict";
import { it } from "node:test";
import { comparableDraft } from "@/app/(main)/character/stored-draft";
import { publicPreviewData } from "@/components/character-editor/public-preview-data";
import { collectImages } from "@/lib/chat-markdown";
import { introContent, introHtml, introMarkdown, storedIntroduction } from "./intro-design";
import { checkDraft, changedFields, draftFromCharacter, draftFromUnknown, emptyDraft, publishRequirements, withFreshIds } from "./validation/character";

const images = [
  { id: "face", url: "/files/face.png", emotion: "기본", code: "main" },
  { id: "a", url: "/files/rain.png", emotion: "재회", code: "rain" },
  { id: "b", url: "/files/secret.png", emotion: "잠긴 원문", code: "rain2", hidden: true },
];
const md = '## **재회**\n> “다시 만나는 날을 기다렸어.”\n- 골목\n- 가로등\n---\n| 이름 | 성격 |\n| --- | --- |\n| {{char}} | 다정 |\nimg:[rain]\nimg:rain2\n![](https://example.test/tracker)';
const draft = { ...emptyDraft(), name: "해솔", images, description: md, introFormat: "markdown" as const, aiSummary: "비밀 요약" };

it("지문·코드·인용문에 직접 붙인 비공개 주소도 공개 소개와 검색용 글에서 제거한다", () => {
  const description = '사진 /files/secret.png\n“여기 /files/secret.png 맞아?”\n`/files/secret.png`';
  for (const introFormat of ["markdown", "plain"] as const) {
    const input = { ...draft, description, introFormat, tagline: "표지 /files/secret.png" };
    const stored = storedIntroduction(input);
    assert.doesNotMatch(stored.description, /secret/);
    assert.doesNotMatch(JSON.stringify(publicPreviewData(input, "나")), /secret/);
    if (introFormat === "markdown") assert.equal(stored.introDesign?.source, description);
  }
});

it("일반 글은 그대로 유지한다. 형식만 변경해도 수정이며 서식 원문은 재편집·복사·복원된다", () => {
  const plain = { ...draft, introFormat: "plain" as const };
  assert.deepEqual(storedIntroduction(plain), { description: md, introDesign: null });
  assert.deepEqual(changedFields(comparableDraft(plain), comparableDraft(draft)), ["description"]);
  assert.equal(draftFromUnknown({ ...draft, aiSummary: undefined }).aiSummary, "");
  assert.equal(checkDraft({ ...draft, description: "img:[rain]\n".repeat(5), details: { info: "img:[rain]" } }, { publish: false }).ok, false);
  const stored = storedIntroduction(draft);
  const reopened = draftFromCharacter({ ...draft, ...stored, scenarios: [] });
  for (const d of [reopened, draftFromUnknown(draft), withFreshIds(draft)]) {
    assert.equal(d.description, md);
    assert.equal(d.introFormat, "markdown");
    assert.equal(d.aiSummary, draft.aiSummary);
    assert.equal(storedIntroduction(d).description, stored.description);
  }
  assert.deepEqual(collectImages(introMarkdown(md, withFreshIds(draft).images)).map(i => i.src), [images[1].url]);
});

it("표·목록·인용·소제목·굵게·구분선을 처리하고 미리보기와 공개가 같은 글과 공개 그림만 전달한다", () => {
  const stored = storedIntroduction(draft);
  const preview = publicPreviewData(draft, "민준");
  assert.equal(preview.card.description, stored.description);
  assert.match(stored.description, /재회[\s\S]*골목\n가로등[\s\S]*이름 성격\n{{char}} 다정/);
  assert.doesNotMatch(stored.description, /[#*|>]|---|img:|https/);
  assert.equal(preview.quote, "다시 만나는 날을 기다렸어.");
  assert.deepEqual(preview.intro, introContent(stored.introDesign, images));
  assert.doesNotMatch(JSON.stringify(preview), /secret|rain2|잠긴 원문|비밀 요약|tracker/);
  assert.ok(preview.intro?.format === "markdown");
  assert.deepEqual(collectImages(preview.intro.blocks).map(i => i.src), [images[1].url]);
  const hidden = images.map(i => i.id === "a" ? { ...i, hidden: true } : i);
  for (const next of [hidden, [images[0]]]) {
    assert.doesNotMatch(JSON.stringify(introContent(stored.introDesign, next)), /rain\.png|secret\.png/);
    assert.doesNotMatch(JSON.stringify(publicPreviewData({ ...draft, images: next }, "독자")), /rain\.png|secret\.png/);
  }
});

it("마크다운은 글 필수·3,000자·공개 이미지 5장까지이며 직접 입력한 6번째도 막는다", () => {
  const check = (description: string) => checkDraft({ ...draft, description }, { publish: false }).ok;
  assert.ok(check("가".repeat(3000)));
  assert.ok(!check("가".repeat(3001)));
  assert.ok(check("본문\n" + "img:[rain]\n".repeat(5)));
  assert.ok(!check("본문\n" + "img:[rain]\n".repeat(6)));
  assert.equal(collectImages(introMarkdown("img:[rain]\n".repeat(6), images)).length, 5);
  assert.ok(publishRequirements({ ...draft, description: "---\nimg:[rain]" }).some(p => p.field === "description"));
});

it("HTML은 접힌 문장까지 읽고 서식·색·접기 이외의 동작과 주소를 제거한다", () => {
  const source = '<div style="color:#123456;position:fixed;background:url(https://example.test)">' +
    '<details><summary>보기</summary><span onclick="bad()" style="color:var(--test)">접힌 글</span></details>' +
    '<button data-command="실행">표시 글</button><script>bad()</script><img src="https://example.test" /></div>';
  const { nodes, issues, text } = introHtml(source);
  assert.match(text, /보기[\s\S]*접힌 글[\s\S]*표시 글/);
  assert.ok(issues.length >= 4);
  assert.match(JSON.stringify(nodes), /#123456/);
  assert.doesNotMatch(JSON.stringify(nodes), /bad|fixed|var\(|command|example|button|script|onclick/);
  const html = { ...draft, introFormat: "html" as const, description: source.padEnd(30000, "끝") };
  assert.ok(checkDraft(html, { publish: false }).ok);
  assert.equal(checkDraft({ ...html, description: html.description + "초" }, { publish: false }).ok, false);
  assert.ok(storedIntroduction(html).description.endsWith("끝"));
});

it("이미지 코드와 이어진 소개 문장을 보존하고 숨김 코드의 짧은 접두사로 그림을 바꾸지 않는다", () => {
  const blocks = introMarkdown("img:rain빗소리 img:rain2다음 장면", images);
  assert.deepEqual(collectImages(blocks).map(i => i.assetId), ["a"]);
  assert.match(JSON.stringify(blocks), /빗소리.*다음 장면/);
  assert.doesNotMatch(JSON.stringify(blocks), /rain2|잠긴 원문|secret/);
});

it("3만 자 원문·접기·공개 그림을 복원하고, 관리자·독자 응답용 글에 비공개 코드와 원문을 남기지 않는다", () => {
  const prefix = '<div style="border:1px solid #aabbcc;background:#ffeedd;display:flex;position:fixed">소개img:[rain]img:[rain2]img:rain2다음&#47;files/secret.png<span>/files/</span>secret.png</div>';
  const last = "<details><summary>후기</summary>마지막 문장</details>";
  const description = prefix.padEnd(30000 - last.length, "가") + last;
  const input = { ...draft, description, introFormat: "html" as const };
  const checked = checkDraft(input, { publish: false });
  assert.ok(checked.ok);
  const stored = storedIntroduction(checked.data);
  assert.match(stored.description, /소개다음[\s\S]*마지막 문장$/);
  assert.equal(draftFromCharacter({ ...input, ...stored, scenarios: [] }).description, description);
  const content = introContent(stored.introDesign, images);
  assert.deepEqual(content, publicPreviewData(input, "독자").intro);
  assert.match(JSON.stringify(content), /border.*rain.png/);
  assert.doesNotMatch(JSON.stringify(content), /secret|rain2|잠긴 원문|비밀 요약|fixed|source/);
  assert.ok(!checkDraft({ ...input, description: "소개" + "img:[rain]".repeat(6) }, { publish: false }).ok);
  assert.ok(!checkDraft({ ...input, description: "<div>".repeat(25) + "끝" }, { publish: false }).ok);
  assert.ok(!checkDraft({ ...input, description: Array.from({ length: 50 }, (_, i) => "<x" + i + "/>").join("") + "<br>".repeat(3001) + "끝" }, { publish: false }).ok);
});

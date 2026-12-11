import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyDraft } from "@/lib/validation/character";
import { findPlaceholderSlips, fixDraftPlaceholders, fixPlaceholderSlips, placeholderSpots } from "./placeholder-slips";

/* 편집기 이름 자리 표기 점검. 실행: pnpm test */

const written = (text: string, template?: boolean) => findPlaceholderSlips(text, { template }).map((s) => s.written);

describe("이름 자리 표기 점검 (findPlaceholderSlips)", () => {
  it("바른 표기({{user}}·{{char}}, 대소문자·띄어쓰기 무관)는 문제 삼지 않는다", () => {
    assert.deepEqual(written("{{user}}와 {{ CHAR }}, {{User}}"), []);
  });

  it("다른 플랫폼 표기와 괄호 짝이 틀린 표기를 찾는다", () => {
    assert.deepEqual(written("[user]의 친구, [CHAR]가 웃는다"), ["[user]", "[CHAR]"]);
    assert.deepEqual(written("{user}와 {{char}, {user}}, {{{user}}}"), ["{user}", "{{char}", "{user}}", "{{{user}}}"]);
    assert.deepEqual(written("<USER>가 <bot>을 본다"), ["<USER>", "<bot>"]);
    assert.deepEqual(written("{{유저}}와 {{캐릭터}}, {{userName}}, [유저]의 집"), ["{{유저}}", "{{캐릭터}}", "{{userName}}", "[유저]"]);
  });

  it("소제목으로 한 줄을 차지한 [user]·마크다운 링크·XML처럼 감싼 <user>는 건너뛴다", () => {
    assert.deepEqual(written("[User]\n이름: 민준\n  [유저]  \n나이: 25"), []);
    assert.deepEqual(written("[user](https://example.com)"), []);
    assert.deepEqual(written("<user>민준은 학생이다</user>"), []);
  });

  it("상태창 디자인에서는 {{유저}} 같은 이름을 항목 값 자리로 보고 건너뛴다", () => {
    assert.deepEqual(written("<b>{{유저}}</b> {user}", true), ["{user}"]);
  });

  it("표준 표기로 고친다 (조사는 대화에 넣을 때 이름에 맞춘다)", () => {
    assert.equal(fixPlaceholderSlips("[user] 미정, {char}가 <USER>를"), "{{user}} 미정, {{char}}가 {{user}}를");
    assert.equal(fixPlaceholderSlips("고칠 것 없음 {{user}}"), "고칠 것 없음 {{user}}");
  });
});

describe("초안 전체 점검 (placeholderSpots·fixDraftPlaceholders)", () => {
  const draft = () => {
    const d = emptyDraft();
    d.name = "윤하빈";
    d.description = "[user]의 소꿉친구";
    d.scenarios = [
      {
        id: "s1",
        title: "클럽",
        situation: "바 카운터에 기댄 [user]의 친구가 한숨을 쉬었다.",
        firstMessage: "{{user}}, 왔어?",
        playGuide: "",
        replySuggestions: ["{user}는 고개를 끄덕인다"],
      },
    ];
    return d;
  };

  it("잘못 쓴 칸을 탭·위치와 함께 알려 준다", () => {
    assert.deepEqual(
      placeholderSpots(draft()).map((s) => [s.tab, s.where, s.slips.map((x) => x.written)]),
      [
        ["profile", "캐릭터 소개", ["[user]"]],
        ["start", "시작 설정 클럽 · 첫 상황", ["[user]"]],
        ["start", "시작 설정 클럽 · 추천 답변", ["{user}"]],
      ],
    );
  });

  it("모두 고치면 잘못 쓴 칸만 바뀌고 원래 초안은 그대로다", () => {
    const before = draft();
    const after = fixDraftPlaceholders(before);
    assert.equal(after.description, "{{user}}의 소꿉친구");
    assert.equal(after.scenarios[0].situation, "바 카운터에 기댄 {{user}}의 친구가 한숨을 쉬었다.");
    assert.deepEqual(after.scenarios[0].replySuggestions, ["{{user}}는 고개를 끄덕인다"]);
    assert.equal(after.scenarios[0].firstMessage, "{{user}}, 왔어?");
    assert.equal(before.description, "[user]의 소꿉친구");
    assert.deepEqual(placeholderSpots(after), []);
  });

  it("고칠 곳이 없으면 같은 초안을 돌려준다", () => {
    const clean = emptyDraft();
    assert.equal(fixDraftPlaceholders(clean), clean);
  });
});

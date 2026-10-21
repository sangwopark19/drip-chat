import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fillPlaceholders } from "@/lib/chat-format";
import { APP_NAME, POINT_NAME, STAR_NAME } from "@/lib/config";
import { fixJosaAfter, withJosa } from "@/lib/josa";

describe("withJosa", () => {
  const sample = (name: string) => ["가", "는", "를", "와", "으로", "랑", "아", "이여"].map((p) => withJosa(name, p)).join(" ");

  it("받침 있는 이름·받침 없는 이름·ㄹ 받침 이름에 맞는 조사를 붙인다", () => {
    assert.equal(sample("민준"), "민준이 민준은 민준을 민준과 민준으로 민준이랑 민준아 민준이여");
    assert.equal(sample("지우"), "지우가 지우는 지우를 지우와 지우로 지우랑 지우야 지우여");
    assert.equal(sample("하늘"), "하늘이 하늘은 하늘을 하늘과 하늘로 하늘이랑 하늘아 하늘이여");
  });

  it("조사는 어느 쪽 모양으로 넘겨도 같다", () => {
    const pairs = [["이", "가"], ["은", "는"], ["을", "를"], ["과", "와"], ["으로", "로"], ["이랑", "랑"], ["이여", "여"]];
    for (const name of ["민준", "지우", "하늘"]) {
      for (const [a, b] of pairs) assert.equal(withJosa(name, a), withJosa(name, b), `${name} ${a}/${b}`);
    }
  });

  it("영문 이름은 한국어로 읽는 소리로 정한다", () => {
    const names = ["Alex", "Mike", "Mark", "Leo", "David", "Tom", "John", "Jane", "Jack", "Eric", "Matt", "Paul", "Kyle"];
    assert.deepEqual(
      names.map((name) => withJosa(name, "가")),
      ["Alex가", "Mike가", "Mark가", "Leo가", "David가", "Tom이", "John이", "Jane이", "Jack이", "Eric이", "Matt이", "Paul이", "Kyle이"],
    );
    assert.deepEqual(["Paul", "Tom", "Alex"].map((name) => withJosa(name, "로")), ["Paul로", "Tom으로", "Alex로"]);
  });

  it("숫자는 한자어 읽기로 정한다", () => {
    assert.deepEqual(["A-17", "2", "3", "10"].map((name) => withJosa(name, "로")), ["A-17로", "2로", "3으로", "10으로"]);
  });

  it("끝의 따옴표·괄호 덧붙임·기호는 건너뛰고, 읽는 소리를 모르면 겸용 표기를 쓴다", () => {
    assert.equal(withJosa('"카일 레이븐"', "를"), '"카일 레이븐"을');
    assert.equal(withJosa("탐정 사무소 '자정'", "는"), "탐정 사무소 '자정'은");
    assert.equal(withJosa("민준(학생)", "와"), "민준(학생)과");
    assert.equal(withJosa("'서하(학생)'", "을"), "'서하(학생)'를");
    assert.equal(withJosa('"민준 (Minjun)"', "를"), '"민준 (Minjun)"을');
    assert.equal(withJosa("민준)", "가"), "민준)이");
    assert.equal(withJosa("서하♡", "이"), "서하♡가");
    assert.equal(withJosa("🐱", "가"), "🐱(이)가");
    assert.equal(withJosa("李", "를"), "李을(를)");
  });

  it("받침과 무관한 조사는 그대로 붙인다", () => {
    assert.equal(withJosa("민준", "의"), "민준의");
    assert.equal(withJosa("민준", "에게"), "민준에게");
  });
});

describe("fillPlaceholders 조사", () => {
  const fill = (text: string, user: string, char = "서하") => fillPlaceholders(text, { user, char });

  it("자리표시 바로 뒤 조사를 이름 받침에 맞춘다", () => {
    const text = "{{user}}가 들어선다. {{char}}는 {{user}}를 본다. {{user}}와 {{user}}랑 {{user}}로 간다.";
    assert.equal(fill(text, "민준"), "민준이 들어선다. 서하는 민준을 본다. 민준과 민준이랑 민준으로 간다.");
    assert.equal(fill(text, "지우"), "지우가 들어선다. 서하는 지우를 본다. 지우와 지우랑 지우로 간다.");
    assert.equal(fill(text, "하늘", "카일 레이븐"), "하늘이 들어선다. 카일 레이븐은 하늘을 본다. 하늘과 하늘이랑 하늘로 간다.");
    assert.equal(fill(text, "Alex"), "Alex가 들어선다. 서하는 Alex를 본다. Alex와 Alex랑 Alex로 간다.");
  });

  it("부르는 말·서술(이다)·겸용 표기도 맞춘다", () => {
    const text =
      '"{{user}}야, 일어나!" "넌 {{user}}야." {{user}}(이)라는 이름. 범인은 {{user}}다. {{user}}였다. {{user}}을(를) 찾는다. {{user}}이(가) 웃는다.';
    assert.equal(
      fill(text, "민준"),
      '"민준아, 일어나!" "넌 민준이야." 민준이라는 이름. 범인은 민준이다. 민준이었다. 민준을 찾는다. 민준이 웃는다.',
    );
    assert.equal(
      fill(text, "지우"),
      '"지우야, 일어나!" "넌 지우야." 지우라는 이름. 범인은 지우다. 지우였다. 지우를 찾는다. 지우가 웃는다.',
    );
  });

  it("조사가 아닌 글은 그대로 둔다", () => {
    const text = "{{user}}의 친구, {{user}}에게, {{user}}다운 선택, {{user}}님, 단골손님({{user}})을 닮은 얼굴";
    assert.equal(fill(text, "민준"), "민준의 친구, 민준에게, 민준다운 선택, 민준님, 단골손님(민준)을 닮은 얼굴");
  });

  it("대소문자·공백이 섞인 자리표시도 바꾸고, 이름은 글자 그대로 넣는다", () => {
    assert.equal(fill("{{ USER }}는 {{Char}}가 좋다.", "$&준"), "$&준은 서하가 좋다.");
  });
});

describe("고정 이름 뒤 조사", () => {
  // 문구는 고정 이름 뒤 조사를 글자로 적는다. 이름 값을 바꾸면 이 검사가 고칠 곳을 알려 준다 (예: 드립 → "드립를").
  it("소스의 APP_NAME·POINT_NAME·STAR_NAME 바로 뒤 조사가 지금 값의 받침에 맞다", () => {
    const values: Record<string, string> = { APP_NAME, POINT_NAME, STAR_NAME };
    const wrong: string[] = [];
    for (const file of readdirSync("src", { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      for (const [index, line] of readFileSync(join("src", file), "utf8").split("\n").entries()) {
        for (const [, key, quote, rest] of line.matchAll(/\{(APP_NAME|POINT_NAME|STAR_NAME)\}(["'”’]?)(.*)/g)) {
          if (fixJosaAfter(values[key] + quote, rest) !== rest) wrong.push(`${file}:${index + 1} ${key}${quote}${rest.slice(0, 8)}`);
        }
      }
    }
    assert.deepEqual(wrong, []);
  });
});

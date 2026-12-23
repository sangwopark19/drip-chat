import assert from "node:assert/strict";
import { test } from "node:test";
import { gameStatusWindow } from "@/lib/game";
import { initialStatusWindow, statusWindowDisplay, statusWindowRule, type StatusWindowConfig } from "@/lib/status-window";
import { emptyGame } from "@/lib/validation/game";
import { readerStatusWindow } from "./reader-status-window";

test("독자의 상태창에는 AI 전용 조건이 없고, 모델과 심사에는 원문을 유지한다", () => {
  const hint = "수첩을 건네면 5점 오른다.";
  const config: StatusWindowConfig = {
    enabled: true,
    fields: [
      { id: "affinity", label: "호감도", initial: "40", hint },
      { id: "where", label: "현재 위치", source: "location", hint: "비공개 설정" },
    ],
    buttons: [{ id: "group", commands: ["check"] }],
  };
  const display = readerStatusWindow(config, {
    start: { location: "사진관" },
    commands: [{ id: "check", name: "확인" }],
  });
  assert.ok(display);
  assert.doesNotMatch(JSON.stringify(display), /수첩|비공개 설정/);
  assert.deepEqual(initialStatusWindow(display), { affinity: "40", where: "사진관" });
  assert.equal(display.fields[1].source, "location");
  assert.equal(display.buttons?.[0].commands[0].name, "확인");
  assert.equal(statusWindowDisplay(config)?.fields[0].hint, hint);
  assert.ok(statusWindowRule(config).includes(hint));
  assert.equal(readerStatusWindow({ ...config, enabled: false }), null);
});

test("독자의 게임 상태창에 수치 제한은 남고 목표·진행 규칙·아이템 규칙 원문은 보내지 않는다", () => {
  const game = emptyGame();
  game.goal = "비공개 목표";
  game.rules = "비공개 진행 규칙";
  game.items[0].hint = "비공개 아이템 규칙";
  const config = gameStatusWindow(game);
  const display = readerStatusWindow(config);
  assert.ok(display);
  assert.deepEqual(display.gameLimits, config.gameLimits);
  assert.equal(display.gameLimits?.xpPerLevel, game.xpPerLevel);
  assert.ok(display.fields.some(f => f.label === game.items[0].name));
  assert.doesNotMatch(JSON.stringify(display), /비공개/);
});

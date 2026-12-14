import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StatusWindowConfig } from "@/db/schema";
import { bodyChars, fillPlaceholders, parseAssistantText } from "@/lib/chat-format";
import {
  activeStatusWindow,
  carryStatusWindow,
  currentStatusWindow,
  initialStatusWindow,
  keepStatusWindow,
  readStatusWindow,
  splitStartDateTime,
  statusWindowChars,
  statusWindowKey,
  statusWindowReserveChars,
  statusWindowTag,
  STATUS_WINDOW_LIMITS,
  statusWindowDisplay,
  stripStatusWindow,
  suggestedStatusSource,
  withStatusWindowOpening,
} from "@/lib/status-window";

const config: StatusWindowConfig = {
  enabled: true,
  title: "오늘의 기록",
  fields: [
    { id: "day", label: "날짜", hint: "M월 D일 요일", initial: "10월 14일 수요일" },
    { id: "time", label: "시간", hint: "HH:MM", initial: "18:30" },
    { id: "place", label: "현재 위치" },
    { id: "love", label: "호감도", hint: "0~100 숫자", initial: "30" },
  ],
};
const window = activeStatusWindow(config)!;
/** 상태창을 켠 작품의 답변 읽기 */
const ON = { statusWindow: true };

const STATUS = '<status date="10월 14일 저녁" location="옥상" emotion="기본"/>';
const reply = (body: string, hud = "") => [STATUS, body, hud].filter(Boolean).join("\n");

describe("고정 상태창 설정", () => {
  it("꺼져 있거나 설정이 없거나 이름 있는 항목이 없으면 쓰지 않는다", () => {
    assert.equal(activeStatusWindow(undefined), null);
    assert.equal(activeStatusWindow(null), null);
    assert.equal(activeStatusWindow({ ...config, enabled: false }), null);
    assert.equal(activeStatusWindow({ enabled: true, fields: [] }), null);
    assert.equal(activeStatusWindow({ enabled: true, fields: [{ id: "a", label: "  " }] }), null);
  });

  it("제목이 없으면 '상태창'이고, 항목 이름의 띄어쓰기는 속성 이름에서 _가 된다", () => {
    const active = activeStatusWindow({ enabled: true, fields: [{ id: "a", label: " 현재  위치 " }] })!;
    assert.equal(active.title, "상태창");
    assert.deepEqual(active.fields, [{ id: "a", label: "현재  위치", key: "현재_위치", hint: "", initial: "" }]);
    assert.equal(statusWindowKey('소지금"=<>(원)'), "소지금(원)");
  });

  it("이름이나 ID가 겹치는 항목, 17번째부터의 항목은 버린다", () => {
    const active = activeStatusWindow({
      enabled: true,
      fields: [
        { id: "a", label: "현재 위치" },
        { id: "b", label: "현재위치" },
        { id: "a", label: "시간" },
        ...Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, label: `항목${i}` })),
      ],
    })!;
    assert.equal(STATUS_WINDOW_LIMITS.fields, 16);
    assert.deepEqual(
      active.fields.map((f) => f.id),
      ["a", ...Array.from({ length: 13 }, (_, i) => `f${i}`)],
    );
  });

  it("값 규칙·시작 값의 {{user}}·{{char}}는 넘겨받은 함수로 채운다", () => {
    const active = activeStatusWindow(
      { enabled: true, fields: [{ id: "a", label: "장소", hint: "{{user}}가 있는 곳", initial: "{{char}}의 방" }] },
      (t) => t.replace("{{user}}", "민준").replace("{{char}}", "서하"),
    )!;
    assert.equal(active.fields[0].hint, "민준가 있는 곳");
    assert.equal(active.fields[0].initial, "서하의 방");
  });
});

describe("상태창 태그 읽기", () => {
  it("정해 둔 항목의 값을 항목 ID로 읽고 본문에서는 태그를 뺀다", () => {
    const raw = reply('*난간에 기댄다.* "왔네?"', '<hud 날짜="10월 14일 수요일" 시간="18:42" 현재_위치="학교 옥상" 호감도="35"/>');
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 14일 수요일", time: "18:42", place: "학교 옥상", love: "35" });
    const parsed = parseAssistantText(raw, ON);
    assert.equal(parsed.body, '*난간에 기댄다.* "왔네?"');
    assert.deepEqual(parsed.meta, { date: "10월 14일 저녁", location: "옥상", emotion: "기본" });
  });

  it("상태창 태그는 본문 글자 수에 들어가지 않는다 (추가 차감 없음)", () => {
    const body = '*난간에 기댄다.* "왔네?"';
    assert.equal(bodyChars(reply(body, '<hud 날짜="10월 14일" 시간="18:42"/>'), undefined, true), bodyChars(reply(body), undefined, true));
    assert.equal(statusWindowChars(reply(body, '<hud 날짜="10월 14일" 시간="18:42"/>')), '<hud 날짜="10월 14일" 시간="18:42"/>'.length);
    assert.equal(statusWindowChars(reply(body)), 0);
  });

  it("모르는 속성은 버리고, 속성 이름의 띄어쓰기·밑줄·대소문자 차이와 항목 ID도 받아 준다", () => {
    const raw = reply("본문", '<HUD 날짜="10월 15일" 날씨="맑음" 현재위치="교실" love="40" mood="좋음"/>');
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 15일", place: "교실", love: "40" });
  });

  it("빠진 항목과 빈 값은 넣지 않는다 (지어내지 않는다)", () => {
    assert.deepEqual(readStatusWindow(reply("본문", '<hud 시간="19:00" 호감도="  "/>'), window), { time: "19:00" });
    assert.equal(readStatusWindow(reply("본문", '<hud 날씨="맑음"/>'), window), undefined);
    assert.equal(readStatusWindow(reply("본문", "<hud/>"), window), undefined);
  });

  it("태그가 없으면 값이 없고 본문은 그대로다", () => {
    const raw = reply("| 날짜 | 시간 |\n| --- | --- |\n| 10월 14일 | 18:30 |");
    assert.equal(readStatusWindow(raw, window), undefined);
    assert.equal(parseAssistantText(raw, ON).body, "| 날짜 | 시간 |\n| --- | --- |\n| 10월 14일 | 18:30 |");
    assert.deepEqual(stripStatusWindow("태그 없는 글 < 부등호 > 는 그대로"), { text: "태그 없는 글 < 부등호 > 는 그대로", attrs: [], chars: 0, tags: [] });
  });

  it("제작자가 프롬프트로 쓰게 한 마크다운 상태창(표·코드 블록)은 본문에 그대로 남는다", () => {
    const table = "```\n[상태창]\n날짜: 10월 14일\n호감도: 35\n```";
    const raw = reply(`본문\n\n${table}`, '<hud 날짜="10월 14일" 호감도="35"/>');
    assert.equal(parseAssistantText(raw, ON).body, `본문\n\n${table}`);
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 14일", love: "35" });
  });

  it("값은 앞뒤 공백을 떼고 줄바꿈·겹친 공백을 한 칸으로 줄인다", () => {
    const raw = reply("본문", '<hud 날짜="  10월   14일 " 현재_위치="학교 &quot;옥상&quot; &amp; 계단"/>');
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 14일", place: '학교 "옥상" & 계단' });
  });

  it("값 안의 > 는 태그 끝으로 보지 않는다", () => {
    const raw = reply("본문", '<hud 날짜="10월 14일" 현재_위치="집 -> 학교"/>');
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 14일", place: "집 -> 학교" });
    assert.equal(parseAssistantText(raw, ON).body, "본문");
  });

  it("값은 모두 합쳐 300자까지만 읽는다: 항목 순서대로 채우고 넘는 값은 줄이며 그 뒤 항목은 버린다", () => {
    const long = "가".repeat(280);
    const raw = reply("본문", `<hud 날짜="${long}" 시간="${"나".repeat(50)}" 호감도="35"/>`);
    const state = readStatusWindow(raw, window)!;
    assert.equal(state.day, long);
    assert.equal(state.time, `${"나".repeat(19)}…`);
    assert.equal("love" in state, false);
    assert.equal(Object.values(state).reduce((sum, v) => sum + [...v].length, 0), STATUS_WINDOW_LIMITS.values);
    // 한 값이 혼자 상한을 넘어도 300자에서 끊는다 (이모지는 한 글자로 센다).
    const one = readStatusWindow(reply("본문", `<hud 날짜="${"😀".repeat(400)}"/>`), window)!;
    assert.equal([...one.day].length, STATUS_WINDOW_LIMITS.values);
    assert.equal(one.day.endsWith("…"), true);
  });

  it("태그를 두 번 쓰면 뒤의 값을 쓰고 둘 다 본문에서 뺀다", () => {
    const raw = reply('<hud 시간="18:00" 호감도="30"/>\n본문 첫 줄\n\n본문 둘째 줄', '<hud 시간="18:30"/>');
    assert.deepEqual(readStatusWindow(raw, window), { time: "18:30", love: "30" });
    assert.equal(parseAssistantText(raw, ON).body, "본문 첫 줄\n\n본문 둘째 줄");
  });

  it("본문 가운데 줄에 있어도 빼고 빈 줄이 겹치지 않는다", () => {
    const raw = `${STATUS}\n첫 문단\n\n<hud 시간="18:30"/>\n\n둘째 문단`;
    assert.equal(parseAssistantText(raw, ON).body, "첫 문단\n\n둘째 문단");
  });

  it("닫는 태그를 따로 쓰거나(/ 없이) 여러 줄로 나눠 써도 읽는다", () => {
    assert.deepEqual(readStatusWindow(reply("본문", '<hud 시간="18:30" 호감도="31"></hud>'), window), { time: "18:30", love: "31" });
    assert.equal(parseAssistantText(reply("본문", '<hud 시간="18:30"></hud>'), ON).body, "본문");
    assert.deepEqual(readStatusWindow(reply("본문", '<hud 시간="18:30">'), window), { time: "18:30" });
    const multi = reply("본문", '<hud\n  날짜="10월 14일"\n  시간="18:30"\n/>');
    assert.deepEqual(readStatusWindow(multi, window), { day: "10월 14일", time: "18:30" });
    assert.equal(parseAssistantText(multi, ON).body, "본문");
  });

  it("모델이 태그를 코드 블록으로 감싸면 울타리까지 뺀다", () => {
    const raw = reply("본문", '```xml\n<hud 시간="18:30"/>\n```');
    assert.equal(parseAssistantText(raw, ON).body, "본문");
    assert.deepEqual(readStatusWindow(raw, window), { time: "18:30" });
  });

  it("생각 블록 안의 태그는 읽지 않는다", () => {
    const raw = `<think>끝에 <hud 시간="00:00"/> 를 써야 한다</think>${reply("본문", '<hud 시간="18:30"/>')}`;
    assert.deepEqual(readStatusWindow(raw, window), { time: "18:30" });
    assert.equal(parseAssistantText(raw, ON).body, "본문");
  });

  it("<hud 로 시작하는 다른 글자는 태그로 보지 않는다", () => {
    const raw = reply("그는 <hudson> 이라고 적었다.");
    assert.equal(parseAssistantText(raw, ON).body, "그는 <hudson> 이라고 적었다.");
  });
});

describe("형식이 깨진 태그", () => {
  it("값 안에 큰따옴표가 섞여도 태그 글자를 본문에 남기지 않고 읽을 수 있는 값만 건진다", () => {
    const raw = reply("본문", '<hud 날짜="그가 "내일"이라 했다" 시간="18:30"/>');
    assert.equal(parseAssistantText(raw, ON).body, "본문");
    assert.equal(readStatusWindow(raw, window)?.time, "18:30");
  });

  it("작은따옴표·따옴표 없는 값도 읽는다", () => {
    assert.deepEqual(readStatusWindow(reply("본문", "<hud 시간='18:30' 호감도='35'/>"), window), { time: "18:30", love: "35" });
    assert.deepEqual(readStatusWindow(reply("본문", "<hud 시간=18:30 호감도=35/>"), window), { time: "18:30", love: "35" });
    assert.equal(parseAssistantText(reply("본문", "<hud 시간=18:30 호감도=35/>"), ON).body, "본문");
  });

  it("닫히지 않은 태그는 그 줄 끝까지만 빼고 다음 줄 본문은 남긴다", () => {
    const raw = `${STATUS}\n<hud 시간="18:30" 호감도="35"\n본문은 다음 줄에서 이어진다.`;
    assert.equal(parseAssistantText(raw, ON).body, "본문은 다음 줄에서 이어진다.");
    assert.deepEqual(readStatusWindow(raw, window), { time: "18:30", love: "35" });
  });

  it("출력 상한에 잘려 값 중간에서 끝난 태그는 끝난 값까지만 읽는다", () => {
    const raw = reply("본문", '<hud 날짜="10월 14일" 시간="18:30" 현재_위치="학교 옥');
    assert.deepEqual(readStatusWindow(raw, window), { day: "10월 14일", time: "18:30" });
    assert.equal(parseAssistantText(raw, ON).body, "본문");
  });
});

describe("스트리밍 중 태그 가리기", () => {
  const full = reply('*난간에 기댄다.* "왔네?"', '<hud 날짜="10월 14일 수요일" 시간="18:42" 현재_위치="학교 옥상" 호감도="35"/>');
  const bodyStart = full.indexOf("*난간");
  const hudStart = full.indexOf("<hud");

  it("한 글자씩 받아도 태그 글자가 본문에 비치지 않는다", () => {
    for (let i = bodyStart; i <= full.length; i++) {
      const body = parseAssistantText(full.slice(0, i), ON).body.trimEnd();
      assert.equal('*난간에 기댄다.* "왔네?"'.startsWith(body), true, `${i}글자까지: ${JSON.stringify(body)}`);
      assert.equal(/[<>]|hud|날짜|호감도/.test(body), false, `${i}글자까지: ${JSON.stringify(body)}`);
    }
  });

  it("속성 하나가 닫힐 때마다 그 값부터 읽는다", () => {
    const upTo = (end: string) => full.slice(0, full.indexOf(end) + end.length);
    assert.equal(readStatusWindow(full.slice(0, hudStart + 4), window), undefined);
    assert.equal(readStatusWindow(upTo('날짜="10월'), window), undefined);
    assert.deepEqual(readStatusWindow(upTo('날짜="10월 14일 수요일"'), window), { day: "10월 14일 수요일" });
    assert.deepEqual(readStatusWindow(upTo('시간="18:42"'), window), { day: "10월 14일 수요일", time: "18:42" });
    assert.deepEqual(readStatusWindow(upTo("현재_위치"), window), { day: "10월 14일 수요일", time: "18:42" });
    assert.deepEqual(readStatusWindow(full, window), { day: "10월 14일 수요일", time: "18:42", place: "학교 옥상", love: "35" });
  });

  it("코드 블록으로 감싸 쓰는 중에도 여는 울타리와 태그를 가린다", () => {
    const fenced = reply("본문", '```\n<hud 시간="18:30"/>\n```');
    for (const end of ["<hud", '<hud 시간="18', '<hud 시간="18:30"/>', '<hud 시간="18:30"/>\n', '<hud 시간="18:30"/>\n`', '<hud 시간="18:30"/>\n``']) {
      const partial = fenced.slice(0, fenced.indexOf(end) + end.length);
      assert.equal(parseAssistantText(partial, ON).body, "본문", JSON.stringify(end));
    }
    assert.equal(parseAssistantText(fenced, ON).body, "본문");
  });

  it("첫 줄 상태 태그를 받는 중에는 지금처럼 빈 본문이다", () => {
    assert.equal(parseAssistantText("<", ON).body, "");
    assert.deepEqual(parseAssistantText('<status date="10월', ON), { meta: {}, body: "" });
  });
});

describe("화면에 보여 줄 값 (이어 가기)", () => {
  const hud = (attrs: string) => `<hud ${attrs}/>`;

  it("대화가 없으면 시작 값을 보여 준다 (시작 값이 없는 항목은 비운다)", () => {
    assert.deepEqual(initialStatusWindow(window), { day: "10월 14일 수요일", time: "18:30", love: "30" });
    assert.deepEqual(currentStatusWindow(window, []), { day: "10월 14일 수요일", time: "18:30", love: "30" });
  });

  it("가장 최근 답변의 값을 쓰고, 답변이 빼먹은 항목은 이전 값을 이어 보여 준다", () => {
    const replies = [
      reply("첫 답변", hud('날짜="10월 14일 수요일" 시간="19:00" 현재_위치="옥상" 호감도="32"')),
      reply("둘째 답변", hud('시간="19:20" 호감도="36"')),
      reply("셋째 답변은 태그를 빼먹었다"),
    ];
    assert.deepEqual(currentStatusWindow(window, replies), { day: "10월 14일 수요일", time: "19:20", place: "옥상", love: "36" });
  });

  it("후보를 바꾸면 그 후보의 값으로 바뀌고, 태그 없는 후보면 앞 답변의 값으로 돌아간다", () => {
    const first = reply("첫 답변", hud('시간="19:00" 호감도="32"'));
    const variants = [reply("후보 1", hud('시간="19:20" 호감도="36"')), reply("후보 2", hud('시간="23:50" 호감도="10"')), reply("후보 3")];
    const shown = (index: number) => currentStatusWindow(window, [first, variants[index]]);
    assert.deepEqual(shown(0), { day: "10월 14일 수요일", time: "19:20", love: "36" });
    assert.deepEqual(shown(1), { day: "10월 14일 수요일", time: "23:50", love: "10" });
    assert.deepEqual(shown(2), { day: "10월 14일 수요일", time: "19:00", love: "32" });
  });

  it("다시 생성하는 동안(빈 답변)에는 앞 답변의 값을 보여 주다가 새 값이 오면 바꾼다", () => {
    const first = reply("첫 답변", hud('시간="19:00"'));
    assert.equal(currentStatusWindow(window, [first, ""]).time, "19:00");
    assert.equal(currentStatusWindow(window, [first, `${STATUS}\n새 답변\n<hud 시간="20:0`]).time, "19:00");
    assert.equal(currentStatusWindow(window, [first, `${STATUS}\n새 답변\n<hud 시간="20:00"`]).time, "20:00");
  });

  it("분기한 방은 복사된 답변까지만 보므로 그 지점의 값이 된다", () => {
    const replies = [reply("1", hud('호감도="40"')), reply("2", hud('호감도="55"')), reply("3", hud('호감도="70"'))];
    assert.equal(currentStatusWindow(window, replies.slice(0, 2)).love, "55");
  });

  it("저장된 값(meta.state)으로도 같은 결과가 나오고, 항목에 없는 키·문자열이 아닌 값은 무시한다", () => {
    const states = [{ time: "19:00", love: "32" }, undefined, { love: "36", toString: "x", extra: "y" }, { time: 7 }] as unknown as (
      | Record<string, string>
      | undefined
    )[];
    assert.deepEqual(carryStatusWindow(window, states), { day: "10월 14일 수요일", time: "19:00", love: "36" });
  });

  it("답변 원문을 최근 것부터 읽은 결과는 저장된 값을 오래된 것부터 이어 간 결과와 같다", () => {
    const replies = [
      reply("1", hud('날짜="10월 15일 목요일" 현재_위치="교실"')),
      reply("2"),
      reply("3", hud('시간="08:10" 호감도="41"')),
      reply("4", hud('현재_위치="복도"')),
      reply("5", '<hud 시간="08:3'),
    ];
    for (let n = 0; n <= replies.length; n++) {
      const shown = replies.slice(0, n);
      assert.deepEqual(
        currentStatusWindow(window, shown),
        carryStatusWindow(
          window,
          shown.map((text) => readStatusWindow(text, window)),
        ),
        `답변 ${n}개`,
      );
    }
    assert.deepEqual(currentStatusWindow(window, replies), { day: "10월 15일 목요일", time: "08:10", place: "복도", love: "41" });
  });
});

describe("상태창 태그 만들기", () => {
  it("견본은 값 자리에 …를 넣고, 값이 있으면 있는 항목만 넣으며 큰따옴표는 작은따옴표로 바꾼다", () => {
    assert.equal(statusWindowTag(window), '<hud 날짜="…" 시간="…" 현재_위치="…" 호감도="…"/>');
    assert.equal(statusWindowTag(window, { time: '18:30 "저녁"', love: "30" }), "<hud 시간=\"18:30 '저녁'\" 호감도=\"30\"/>");
    assert.equal(statusWindowTag(window, {}), "");
  });

  it("만든 태그를 다시 읽으면 같은 값이 나온다", () => {
    const values = { day: "10월 14일 수요일", time: "18:30", place: "옥상", love: "30" };
    assert.deepEqual(readStatusWindow(reply("본문", statusWindowTag(window, values)), window), values);
  });

  it("답변을 고치면 원래 태그를 끝에 다시 붙인다 (고친 글에 태그가 있으면 그대로)", () => {
    const original = reply("원래 본문", '<hud 시간="18:30"/>');
    const edited = `${STATUS}\n고친 본문`;
    assert.equal(keepStatusWindow(edited, original), `${edited}\n<hud 시간="18:30"/>`);
    assert.equal(keepStatusWindow(`${edited}\n<hud 시간="20:00"/>`, original), `${edited}\n<hud 시간="20:00"/>`);
    assert.equal(keepStatusWindow(edited, reply("태그 없는 원래 본문")), edited);
  });

  it("출력 상한 여유는 값 300자와 태그 글자만큼이고 꺼져 있으면 0이다", () => {
    assert.equal(statusWindowReserveChars({ ...config, enabled: false }), 0);
    assert.equal(statusWindowReserveChars(undefined), 0);
    const chars = statusWindowReserveChars(config);
    assert.equal(chars >= STATUS_WINDOW_LIMITS.values + statusWindowTag(window).length - 4, true);
    assert.equal(chars < STATUS_WINDOW_LIMITS.values + 100, true);
  });
});

describe("시작 값 출처 (시작 설정의 날짜·시간·장소)", () => {
  const sourced: StatusWindowConfig = {
    enabled: true,
    fields: [
      { id: "day", label: "날짜", initial: "12월 1일 월요일", source: "date" },
      { id: "time", label: "시간", initial: "07:00", source: "time" },
      { id: "place", label: "장소", initial: "기숙사 현관", source: "location" },
      { id: "love", label: "호감도", initial: "30" },
    ],
  };

  it("시작 날짜·시간 한 칸을 날짜 부분과 시간 부분으로 나눈다", () => {
    assert.deepEqual(splitStartDateTime("12월 3일 정오"), { date: "12월 3일", time: "정오" });
    assert.deepEqual(splitStartDateTime("3월 2일 오후 4시"), { date: "3월 2일", time: "오후 4시" });
    assert.deepEqual(splitStartDateTime("2026.03.02 16:00"), { date: "2026.03.02", time: "16:00" });
    assert.deepEqual(splitStartDateTime("월요일, 늦은 밤"), { date: "월요일", time: "늦은 밤" });
    assert.deepEqual(splitStartDateTime("개학 첫날 아침 8시 반쯤"), { date: "개학 첫날", time: "아침 8시 반쯤" });
    assert.deepEqual(splitStartDateTime("오후 4시"), { date: "", time: "오후 4시" });
    // 시간 낱말이 없으면 모두 날짜다 (낱말 안에 붙은 '밤'은 나누지 않는다)
    assert.deepEqual(splitStartDateTime("어느 겨울밤"), { date: "어느 겨울밤", time: "" });
    assert.deepEqual(splitStartDateTime("늦은 가을"), { date: "늦은 가을", time: "" });
    assert.deepEqual(splitStartDateTime(""), { date: "", time: "" });
  });

  it("고른 시작 설정의 값을 시작 값으로 쓰고, 없는 값은 직접 적은 값을 쓴다", () => {
    const start = { date: "12월 3일 정오", location: "학원 옥상" };
    const window = activeStatusWindow(sourced, undefined, start)!;
    assert.deepEqual(initialStatusWindow(window), { day: "12월 3일", time: "정오", place: "학원 옥상", love: "30" });
    // 시작 설정에 시간이 없으면 직접 적은 시간을 쓴다
    const noTime = activeStatusWindow(sourced, undefined, { date: "12월 3일", location: "" })!;
    assert.deepEqual(initialStatusWindow(noTime), { day: "12월 3일", time: "07:00", place: "기숙사 현관", love: "30" });
    // 시작 설정을 넘기지 않으면 직접 적은 값 (출처가 없는 이전 설정과 같다)
    assert.deepEqual(initialStatusWindow(activeStatusWindow(sourced)!), {
      day: "12월 1일 월요일",
      time: "07:00",
      place: "기숙사 현관",
      love: "30",
    });
  });

  it("첫 장면 태그와 첫 화면 값이 같은 시작 설정 값을 쓴다", () => {
    const start = { date: "12월 3일 정오", location: "학원 옥상" };
    assert.equal(
      withStatusWindowOpening("첫 장면", sourced, undefined, start),
      '첫 장면\n<hud 날짜="12월 3일" 시간="정오" 장소="학원 옥상" 호감도="30"/>',
    );
    assert.deepEqual(currentStatusWindow(activeStatusWindow(sourced, undefined, start)!, []), {
      day: "12월 3일",
      time: "정오",
      place: "학원 옥상",
      love: "30",
    });
  });

  it("출처가 없는 항목은 시작 설정을 넘겨도 이전과 같다", () => {
    assert.equal(withStatusWindowOpening("첫 장면", config, undefined, { date: "1월 1일 밤", location: "집" }), withStatusWindowOpening("첫 장면", config));
  });

  it("{{user}}·{{char}}도 바꾸고, 모르는 출처는 직접 입력으로 본다", () => {
    const fill = (t: string) => t.replaceAll("{{user}}", "민준");
    const window = activeStatusWindow(sourced, fill, { date: "", location: "{{user}}의 집" })!;
    assert.equal(initialStatusWindow(window).place, "민준의 집");
    const odd = { enabled: true, fields: [{ id: "a", label: "날짜", initial: "x", source: "weather" }] } as unknown as StatusWindowConfig;
    assert.equal(activeStatusWindow(odd, undefined, { date: "1일" })!.fields[0].initial, "x");
  });

  it("프리셋의 날짜·시간·장소 항목은 출처를 미리 고른다", () => {
    assert.equal(suggestedStatusSource("날짜"), "date");
    assert.equal(suggestedStatusSource("시간"), "time");
    assert.equal(suggestedStatusSource("현재 위치"), "location");
    assert.equal(suggestedStatusSource("호감도"), undefined);
  });
});

describe("화면용 상태창 (statusWindowDisplay)", () => {
  const commands = [
    { id: "k1", name: "기록확인", description: "기록" },
    { id: "k2", name: "다음날", description: "" },
  ];

  it("버튼·디자인이 없으면 activeStatusWindow와 같다", () => {
    assert.deepEqual(statusWindowDisplay(config), activeStatusWindow(config));
    assert.equal(statusWindowDisplay({ ...config, enabled: false }), null);
  });

  it("묶음의 단축어 id를 지금 단축어로 풀고, 지운 단축어·빈 묶음은 뺀다", () => {
    const display = statusWindowDisplay(
      {
        ...config,
        buttons: [
          { id: "g1", label: "기록", commands: ["k1", "gone", "k1"] },
          { id: "g2", label: "빈", commands: ["gone"] },
        ],
      },
      { commands },
    );
    assert.deepEqual(display?.buttons, [{ id: "g1", label: "기록", commands: [{ id: "k1", name: "기록확인", description: "기록" }] }]);
  });

  it("디자인은 정리한 트리로 보내고, {{char}}·{{user}}만 이름으로 바꾼다 (이름의 꺾쇠는 글자로 남는다)", () => {
    const display = statusWindowDisplay(
      { ...config, template: '<div title="{{user}}의 기록">{{char}} · {{호감도}}<script>alert(1)</script></div>' },
      { fill: (t) => t.replaceAll("{{char}}", "<b>서린</b>").replaceAll("{{user}}", "민재") },
    );
    assert.deepEqual(display?.design, [{ t: "div", a: { title: "민재의 기록" }, c: ["<b>서린</b> · {{호감도}}"] }]);
  });

  it("제목·버튼 묶음 이름·단축어 설명의 이름 자리도 채운다", () => {
    const display = statusWindowDisplay(
      { ...config, title: "{{user}}의 하루", buttons: [{ id: "g1", label: "{{char}}에게", commands: ["k1"] }] },
      { commands: [{ id: "k1", name: "묻기", description: "{{char}}가 {{user}}에게 묻는다" }], fill: (t) => fillPlaceholders(t, { user: "민재", char: "서린" }) },
    );
    assert.equal(display?.title, "민재의 하루");
    assert.deepEqual(display?.buttons, [{ id: "g1", label: "서린에게", commands: [{ id: "k1", name: "묻기", description: "서린이 민재에게 묻는다" }] }]);
  });

  it("허용한 것이 하나도 없는 디자인은 없는 것으로 본다", () => {
    assert.equal(statusWindowDisplay({ ...config, template: "<script>alert(1)</script>" })?.design, undefined);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CastMember } from "@/db/schema";
import { castCardsSection, castRosterSection, findCastMentions, selectCast, type CastSelection } from "@/lib/ai/cast";
import { CAST_OPENING_TURNS, CAST_TURN_MAX_CARDS, CAST_TURN_MAX_CHARS } from "@/lib/config";

const member = (id: string, name: string, extra: Partial<CastMember> = {}): CastMember => ({
  id,
  name,
  aliases: [],
  keywords: [],
  role: "",
  profile: `${name}의 설정`,
  speech: "",
  relations: "",
  ...extra,
});

const names = (text: string, cast: CastMember[], main = "") =>
  [...findCastMentions(text, cast, main).keys()].map((id) => cast.find((m) => m.id === id)?.name);
const loaded = (selection: CastSelection) => selection.loaded.map((m) => m.name);
const trace = (selection: CastSelection, name: string) => selection.trace.find((t) => t.name === name);
const user = (content: string) => ({ role: "user" as const, content });
const reply = (content: string) => ({ role: "assistant" as const, content });

describe("이름 찾기 (한국어 낱말 경계)", () => {
  const yoon = member("y", "윤");
  const yoonseo = member("ys", "윤서");
  const cast = [yoon, yoonseo];

  it("'윤서'가 나온 자리에서 '윤'을 다시 세지 않는다", () => {
    assert.deepEqual(names("윤서가 왔다", cast), ["윤서"]);
    assert.deepEqual(names("윤서야, 윤서!", cast), ["윤서"]);
  });

  it("한 글자 이름은 뒤가 비었거나 조사·호칭일 때만 그 인물이다", () => {
    assert.deepEqual(names("윤이 웃었다", cast), ["윤"]);
    assert.deepEqual(names("윤이가 말했다", cast), ["윤"]);
    assert.deepEqual(names("윤 씨, 여기요", cast), ["윤"]);
    assert.deepEqual(names("윤아, 이리 와", cast), ["윤"]);
    assert.deepEqual(names("윤 선배님한테 물어봐", cast), ["윤"]);
    assert.deepEqual(names('"윤." 하고 불렀다', cast), ["윤"]);
    // 높임 '요'는 조사 뒤에서만 받는다.
    assert.deepEqual(names("윤서는 어디 갔어요? 윤이는요?", cast), ["윤서", "윤"]);
    assert.deepEqual(names("윤은요?", cast), ["윤"]);
  });

  it("다른 낱말의 일부는 세지 않는다", () => {
    assert.deepEqual(names("윤리 시간", cast), []);
    assert.deepEqual(names("윤기가 흐른다", cast), []);
    assert.deepEqual(names("소윤이 왔다", cast), []);
    const short = [member("m", "민"), member("s", "수")];
    assert.deepEqual(names("민요를 부른다", short), []);
    assert.deepEqual(names("수요일에 보자", short), []);
    assert.deepEqual(names("민이요? 수는요?", short), ["민", "수"]);
  });

  it("한 글에 둘 다 나오면 둘 다 찾는다", () => {
    assert.deepEqual(names("윤서가 윤을 불렀다", cast).sort(), ["윤", "윤서"]);
  });

  it("별명·영문 이름도 찾고, 영문은 낱말 단위로만 본다", () => {
    const more = [member("k", "Kai", { aliases: ["카이"] }), member("m", "민재", { aliases: ["민재 선배", "회장"] })];
    assert.deepEqual(names("kai가 웃었다", more), ["Kai"]);
    assert.deepEqual(names("Kaiser 맥주", more), []);
    assert.deepEqual(names("카이는 말이 없다", more), ["Kai"]);
    assert.equal(findCastMentions("회장님이 오셨다", more).get("m"), "회장");
    // 긴 별명이 먼저 걸려 걸린 이름으로 남는다.
    assert.equal(findCastMentions("민재 선배가 왔다", more).get("m"), "민재 선배");
  });

  it("캐릭터 본인 이름과 겹치는 자리는 먼저 가린다", () => {
    const short = [member("m", "민재")];
    assert.deepEqual(names("민재희가 웃었다", short, "민재희"), []);
    assert.deepEqual(names("민재희가 민재를 봤다", short, "민재희"), ["민재"]);
  });

  it("두 글자 이상 공식 이름은 성을 붙여 불러도 찾는다 (한 글자 이름·별명은 아니다)", () => {
    const more = [member("m", "민재", { aliases: ["회장"] }), member("ys", "윤서"), member("y", "윤")];
    assert.deepEqual(names("김민재가 왔다", more), ["민재"]);
    assert.deepEqual(names('"김민재!" 하고 불렀다', more), ["민재"]);
    assert.deepEqual(names("남궁민재 씨, 들어오세요", more), ["민재"]);
    assert.deepEqual(names("하윤서가 왔다", more), ["윤서"]);
    // 성 앞에 한글이 더 있으면 다른 낱말이다.
    assert.deepEqual(names("박김민재가 왔다", more), []);
    // 성이 아닌 글자가 붙은 낱말은 세지 않는다.
    const nouns = [member("h", "하늘"), member("n", "나리")];
    assert.deepEqual(names("밤하늘이 맑다. 개나리가 피었다", nouns), []);
    assert.deepEqual(names("한하늘이 웃었다", nouns), ["하늘"]);
    // 한 글자 이름과 별명 앞의 한글은 지금처럼 다른 낱말로 본다.
    assert.deepEqual(names("소윤이 왔다", more), []);
    assert.deepEqual(names("부회장이 왔다", more), []);
  });

  it("두 글자 이상 이름도 뒤에 한 글자가 더 붙은 긴 이름이면 세지 않는다", () => {
    const short = [member("m", "민재", { aliases: ["회장"] })];
    assert.deepEqual(names("민재희가 왔다", short), []);
    assert.deepEqual(names("민재희", short), []);
    assert.deepEqual(names("민재희 선배한테 물어봐", short), []);
    assert.deepEqual(names("민재희라는 애가 전학 왔대", short), []);
    assert.deepEqual(names("김민재희가 왔다", short), []);
    assert.deepEqual(names("회장실에서 기다려", short), []);
    // 명단에 긴 이름이 있으면 긴 이름이 먼저 걸린다.
    const both = [member("m", "민재"), member("mh", "민재희")];
    assert.deepEqual(names("민재희가 왔다", both), ["민재희"]);
    assert.deepEqual(names("민재희가 민재를 불렀다", both).sort(), ["민재", "민재희"]);
  });

  it("두 글자 이상 이름 뒤의 조사·호칭·서술 어미와 띄어 쓰지 않은 말은 그 인물로 센다", () => {
    const short = [member("m", "민재"), member("s", "서윤")];
    for (const text of [
      "민재가", "민재는요?", "민재한테서", "민재 선배님이", "민재선배님께서는", "민재야", "민재다", "민재지?", "민재라고 해", "민재였잖아",
      "민재인가?", "민재임", "민재꺼야", "민재좀 불러 줘", "민재같은 애", "민재어디갔어", "민재엄마가 왔어", "민재왔어?", "민재ㅋㅋ", "민재!",
      "민재잖아", "민재안와?", "민재왔네", "민재집에 가자", "민재좋아", "민재형이랑", "민재선배가", "민재예요",
    ]) {
      assert.deepEqual(names(text, short), ["민재"], text);
    }
    for (const text of ["서윤이", "서윤이가", "서윤아", "서윤이라고 해", "서윤이었어", "서윤이네 집", "서윤입니다"]) {
      assert.deepEqual(names(text, short), ["서윤"], text);
    }
  });
});

describe("인물 카드 고르기", () => {
  const cast = [
    member("a", "민재", { aliases: ["회장"] }),
    member("b", "서윤"),
    member("c", "도현", { keywords: ["농구부"] }),
    member("d", "하린"),
    member("e", "지호"),
    member("f", "유나"),
  ];

  it("인물 카드가 없으면 아무것도 고르지 않는다", () => {
    assert.deepEqual(selectCast({ cast: [], history: [user("민재야")] }), { loaded: [], trace: [] });
    assert.deepEqual(selectCast({ cast: null, history: [user("민재야")] }), { loaded: [], trace: [] });
  });

  it("방금 사용자가 부른 인물과 최근 대화에 나온 인물을 불러오고 까닭을 남긴다", () => {
    const selection = selectCast({
      cast,
      history: [user("안녕"), reply('<status date="" location="" emotion=""/>\n*서윤이 손을 흔든다.*'), user("회장은 어디 갔어?")],
    });
    assert.deepEqual(loaded(selection), ["민재", "서윤"]);
    assert.deepEqual(trace(selection, "민재"), { id: "a", name: "민재", reason: "user", match: "회장", loaded: true, chars: 6 });
    assert.equal(trace(selection, "서윤")?.reason, "recent");
    assert.deepEqual(trace(selection, "도현"), { id: "c", name: "도현", reason: null, loaded: false, chars: 6 });
  });

  it("키워드는 이름이 나오지 않아도 카드를 불러온다 (가장 낮은 순위)", () => {
    const selection = selectCast({ cast, history: [user("농구부 연습 보러 가자")] });
    assert.deepEqual(loaded(selection), ["도현"]);
    assert.deepEqual(trace(selection, "도현"), { id: "c", name: "도현", reason: "keyword", match: "농구부", loaded: true, chars: 6 });
  });

  it("직전 답변의 상태 태그가 밝힌 장면 인물은 이름이 다시 나오지 않아도 이어서 불러온다", () => {
    const history = [
      user("들어간다"),
      reply('<status date="5월 2일" location="학생회실" emotion="기본" cast="서윤, 하린"/>\n*두 사람이 고개를 든다.*'),
      user("오늘 날씨 좋다"),
    ];
    const selection = selectCast({ cast, history });
    assert.deepEqual(loaded(selection), ["서윤", "하린"]);
    assert.equal(trace(selection, "서윤")?.reason, "scene");
    assert.equal(trace(selection, "하린")?.reason, "scene");
  });

  it("기록 원문에서 못 읽으면 저장된 meta.cast로 장면 인물을 잇는다", () => {
    const history = [user("들어간다"), reply("*두 사람이 고개를 든다.*"), user("오늘 날씨 좋다")];
    const selection = selectCast({ cast, history, sceneCast: ["서윤", "하린"] });
    assert.deepEqual(loaded(selection), ["서윤", "하린"]);
    assert.equal(trace(selection, "하린")?.reason, "scene");
    // meta.cast도 없으면 장면 인물이 없다.
    assert.deepEqual(loaded(selectCast({ cast, history })), []);
  });

  it("답변이 cast를 빠뜨리면 바로 앞 답변이 밝힌 장면을 잇고, cast=\"\"면 장면이 비었다고 본다", () => {
    const scene = reply('<status date="" location="" emotion="" cast="서윤"/>\n*자리에 앉는다.*');
    const missing = reply('<status date="" location="" emotion=""/>\n*창밖을 본다.*');
    const filler = (n: number) => Array.from({ length: n }, () => [user("응"), missing]).flat();
    assert.deepEqual(loaded(selectCast({ cast, history: [user("가자"), scene, ...filler(1), user("응")] })), ["서윤"]);
    const empty = reply('<status date="" location="" emotion="" cast=""/>\n*혼자 걷는다.*');
    assert.deepEqual(loaded(selectCast({ cast, history: [user("가자"), scene, user("나간다"), empty, user("응")] })), []);
  });

  it("시작 장면 등장인물은 첫 턴들에만 불러온다", () => {
    const scenario = { castIds: ["d"], firstSpeakerId: "e" };
    const opening = reply('<status date="" location="" emotion="기본"/>\n*교실.*');
    const first = selectCast({ cast, scenario, fromStart: true, history: [opening, user("안녕")] });
    assert.deepEqual(loaded(first), ["하린", "지호"]);
    assert.equal(trace(first, "하린")?.reason, "opening");
    // 기록에 대화 시작점이 없으면(긴 대화) 시작 장면 인물을 다시 불러오지 않는다.
    assert.deepEqual(loaded(selectCast({ cast, scenario, fromStart: false, history: [opening, user("안녕")] })), []);
    const later = [opening, ...Array.from({ length: CAST_OPENING_TURNS }, () => [user("응"), reply("*끄덕인다.*")]).flat(), user("응")];
    assert.deepEqual(loaded(selectCast({ cast, scenario, fromStart: true, history: later })), []);
  });

  it("항상 불러오기는 장면에 없어도 가장 먼저 불러온다", () => {
    const pinned = cast.map((m) => (m.id === "f" ? { ...m, pinned: true } : m));
    const selection = selectCast({ cast: pinned, history: [user("민재야")], budget: { maxCards: 1 } });
    assert.deepEqual(loaded(selection), ["유나"]);
    assert.equal(trace(selection, "유나")?.reason, "pinned");
    assert.deepEqual(trace(selection, "민재"), { id: "a", name: "민재", reason: "user", match: "민재", loaded: false, chars: 6, dropped: "count" });
  });

  it("예산을 넘으면 순위대로 채우고 넘친 인물은 까닭과 함께 남긴다", () => {
    const big = cast.map((m) => ({ ...m, profile: "가".repeat(2500), pinned: m.id === "f" }));
    const history = [
      reply('<status date="" location="" emotion="" cast="민재,서윤,도현,하린,지호"/>\n*모두 모였다.*'),
      user("지호야, 이거 봐"),
    ];
    const selection = selectCast({ cast: big, history });
    // 글자 수 예산 6,000자: 항상 불러오기(유나) → 방금 부른 지호. 나머지 장면 인물은 글자 수로 빠진다.
    assert.deepEqual(loaded(selection), ["지호", "유나"]);
    assert.equal(trace(selection, "지호")?.reason, "user");
    for (const name of ["민재", "서윤", "도현", "하린"]) {
      assert.equal(trace(selection, name)?.dropped, "chars");
      assert.equal(trace(selection, name)?.loaded, false);
      assert.equal(trace(selection, name)?.reason, "scene");
    }
    assert.ok(selection.loaded.reduce((sum, m) => sum + m.profile.length, 0) <= CAST_TURN_MAX_CHARS);

    // 카드 수 예산: 짧은 카드 6장이면 4장까지만.
    const short = selectCast({ cast: cast.map((m) => ({ ...m, pinned: m.id === "f" })), history });
    assert.equal(short.loaded.length, CAST_TURN_MAX_CARDS);
    assert.deepEqual(loaded(short), ["민재", "서윤", "지호", "유나"]);
    assert.deepEqual(
      short.trace.filter((t) => t.dropped).map((t) => [t.name, t.dropped]),
      [["도현", "count"], ["하린", "count"]],
    );
    // 넘쳐도 명단에는 전원이 남는다.
    const roster = castRosterSection(big, (t) => t, "턴 문맥");
    for (const m of big) assert.match(roster, new RegExp(`^- ${m.name}`, "m"));
  });

  it("장면에 인물이 많아도 사용자가 방금 부른 장면 밖 인물의 카드는 들어간다 (user가 scene보다 먼저)", () => {
    const scene = reply('<status date="" location="" emotion="" cast="민재,서윤,도현,하린,지호"/>\n*다섯이 모여 있다.*');
    // 카드 수 예산(4장): 방금 부른 유나 → 장면 인물은 명단 순서로 3명까지.
    const byCount = selectCast({ cast, history: [scene, user("유나는 어디 갔어?")] });
    assert.deepEqual(loaded(byCount), ["민재", "서윤", "도현", "유나"]);
    assert.deepEqual(trace(byCount, "유나"), { id: "f", name: "유나", reason: "user", match: "유나", loaded: true, chars: 6 });
    assert.deepEqual(
      byCount.trace.filter((t) => t.dropped).map((t) => [t.name, t.reason, t.dropped]),
      [["하린", "scene", "count"], ["지호", "scene", "count"]],
    );
    // 글자 수 예산(6,000자): 2,500자 카드면 유나와 장면 인물 한 명. 별명으로 불러도 같다.
    const big = cast.map((m) => ({ ...m, profile: "가".repeat(2500), aliases: m.id === "f" ? ["윤아 언니"] : m.aliases }));
    const byChars = selectCast({ cast: big, history: [scene, user("윤아 언니한테 물어보자")] });
    assert.deepEqual(loaded(byChars), ["민재", "유나"]);
    assert.equal(trace(byChars, "유나")?.match, "윤아 언니");
    for (const name of ["서윤", "도현", "하린", "지호"]) assert.equal(trace(byChars, name)?.dropped, "chars");
    // 장면에 있으면서 방금 불린 인물도 user로 먼저 들어간다.
    const inScene = selectCast({ cast: big, history: [scene, user("지호야, 하린이 좀 불러 줘")] });
    assert.deepEqual(loaded(inScene), ["하린", "지호"]);
    // 빠진 장면 인물도 명단에는 남는다.
    const roster = castRosterSection(big, (t) => t, "턴 문맥");
    for (const m of big) assert.match(roster, new RegExp(`^- ${m.name}`, "m"));
  });

  it("큰 카드가 글자 수로 빠져도 뒤의 작은 카드는 들어간다", () => {
    const mixed = [member("a", "민재", { profile: "가".repeat(3000) }), member("b", "서윤", { profile: "나".repeat(2000) }), member("c", "도현", { profile: "다".repeat(3000) }), member("d", "하린", { profile: "짧다" })];
    const selection = selectCast({ cast: mixed, history: [user("민재, 서윤, 도현, 하린 다 모여")] });
    assert.deepEqual(loaded(selection), ["민재", "서윤", "하린"]);
    assert.equal(trace(selection, "도현")?.dropped, "chars");
  });

  it("본문이 빈 카드는 불러오지 않는다 (명단만으로 충분)", () => {
    const blank = [member("a", "민재", { profile: "", role: "학생회장" })];
    const selection = selectCast({ cast: blank, history: [user("민재야")] });
    assert.deepEqual(loaded(selection), []);
    assert.deepEqual(trace(selection, "민재"), { id: "a", name: "민재", reason: "user", match: "민재", loaded: false, chars: 0, dropped: "empty" });
  });

  it("불러온 카드는 고른 순서가 아니라 명단 순서다", () => {
    const selection = selectCast({ cast, history: [user("유나랑 민재 불러 줘")] });
    assert.deepEqual(loaded(selection), ["민재", "유나"]);
  });
});

describe("프롬프트 글", () => {
  const fill = (t: string) => t.replaceAll("{{user}}", "지우");

  it("명단은 이름·별명·한 줄 역할만 담는다", () => {
    const roster = castRosterSection(
      [member("a", "민재", { aliases: ["회장", "재"], role: "학생회장. {{user}}의 선배", profile: "비밀 설정" }), member("b", "서윤")],
      fill,
      "턴 문맥",
    );
    const lines = roster.split("\n");
    assert.equal(lines[0], "# 등장인물 목록");
    assert.match(lines[1], /턴 문맥의 '이번 장면 인물'/);
    assert.deepEqual(lines.slice(2), ["- 민재 (별명: 회장, 재): 학생회장. 지우의 선배", "- 서윤"]);
    assert.doesNotMatch(roster, /비밀 설정/);
  });

  it("카드 본문은 쓴 칸만 넣는다", () => {
    const cards = castCardsSection(
      [member("a", "민재", { profile: "{{user}}를 아낀다.", speech: '"그래."', relations: "" }), member("b", "서윤", { profile: "" })],
      fill,
    );
    assert.equal(
      cards,
      ['# 이번 장면 인물 (등장인물 목록 중 지금 장면에 있거나 방금 언급된 인물의 설정)', "## 민재", "[인물 설정]", "지우를 아낀다.", "[말투·대표 대사]", '"그래."'].join("\n"),
    );
    assert.equal(castCardsSection([], fill), "");
  });
});

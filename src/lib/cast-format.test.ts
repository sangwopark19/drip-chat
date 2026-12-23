import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CastMember } from "@/db/schema";
import {
  canonicalCastNames,
  castAttr,
  castNamedText,
  decodeSpeakerMarks,
  dropPartialSpeakerMarker,
  encodeSpeakerMarks,
  hasSpeakerMarker,
  castCardChars,
  cleanCastName,
  findCastMember,
  firstSpeakerOptions,
  isCastNoneWord,
  openingCast,
  parseSpeakerMarkers,
  publicCast,
  resolveCastSpeaker,
  speakerMarker,
  speakerMarkersToNames,
  speakerResolver,
  speakerRoster,
  speakerTranscript,
  splitCastAttr,
  splitSpeakerMarks,
  stripSpeakerMarkers,
  withSpeaker,
  withUnknownSpeakers,
} from "@/lib/cast-format";
import { bodyChars, parseAssistantText, statusLineOf, statusTag } from "@/lib/chat-format";

const member = (id: string, name: string, extra: Partial<CastMember> = {}): CastMember => ({
  id,
  name,
  aliases: [],
  keywords: [],
  role: "",
  profile: "",
  speech: "",
  relations: "",
  ...extra,
});

const cast = [member("a", "민재", { aliases: ["재", "민재 선배"], imageId: "img-a" }), member("b", "서윤"), member("c", "Kai")];

describe("상태 태그 cast 값", () => {
  it("쉼표로 나눠 읽고 빈 값·'없음'·중복은 버린다", () => {
    assert.deepEqual(splitCastAttr("민재, 서윤"), ["민재", "서윤"]);
    assert.deepEqual(splitCastAttr("민재，서윤、Kai;민재"), ["민재", "서윤", "Kai"]);
    assert.deepEqual(splitCastAttr(""), []);
    assert.deepEqual(splitCastAttr(" 없음 "), []);
    assert.deepEqual(splitCastAttr("none"), []);
  });

  it("별명·대소문자를 공식 이름으로 맞추고 명단에 없는 이름은 버리며 명단 순서로 돌려준다", () => {
    assert.deepEqual(canonicalCastNames(["서윤", "민재 선배", "지나가던 행인", "KAI"], cast), ["민재", "서윤", "Kai"]);
    assert.deepEqual(canonicalCastNames(["재", "민재"], cast), ["민재"]);
    assert.deepEqual(canonicalCastNames([], cast), []);
  });

  it("이름이 별명보다 먼저다", () => {
    const overlap = [member("x", "하루", { aliases: ["봄"] }), member("y", "봄")];
    assert.equal(findCastMember(overlap, "봄")?.id, "y");
    assert.equal(findCastMember(overlap, " 하루 ")?.id, "x");
    assert.equal(findCastMember(overlap, ""), undefined);
  });

  it("태그 값으로 쓸 때 태그를 깨뜨리는 글자를 뺀다", () => {
    assert.equal(castAttr(["민재", '서"윤', "A,B"]), "민재,서윤,AB");
    assert.equal(castAttr(["민;재", "서*윤", "“Kai”"]), "민재,서윤,Kai");
    assert.equal(castAttr([]), "");
  });

  it("이름·별명 입력칸은 쓸 수 없는 글자를 뺀다 (cast 구분자 ; 와 화자 표시가 담지 못하는 * “ ” 포함)", () => {
    assert.equal(cleanCastName('민"재;@*<>“”,，、\n'), "민재");
    assert.equal(cleanCastName("민재 선배"), "민재 선배");
  });

  it("'없음'처럼 빈 장면으로 읽는 말을 알아본다", () => {
    for (const word of ["없음", " None ", "-", "…", "..."]) assert.equal(isCastNoneWord(word), true, word);
    assert.equal(isCastNoneWord("없음이"), false);
    assert.equal(isCastNoneWord("민재"), false);
  });
});

describe("화자 표시(@이름@)", () => {
  it("표시가 없는 글은 원문 그대로 화자 없는 조각 하나다", () => {
    const text = '*문이 열린다.*\n\n"왔어?"';
    assert.deepEqual(parseSpeakerMarkers(text), [{ text }]);
    assert.deepEqual(parseSpeakerMarkers(""), []);
    assert.equal(stripSpeakerMarkers(text), text);
  });

  it("줄 앞의 표시는 그 줄 전체에 적용하고, 표시 없는 줄은 화자 없는 조각으로 묶는다", () => {
    const text = ['*교실 문이 열린다.*', "", '@민재@ "야, 어디 가?" *가방을 든다.*', '@서윤@ "매점."', "*둘이 복도로 나간다.*", "*종이 울린다.*"].join("\n");
    assert.deepEqual(parseSpeakerMarkers(text), [
      { text: "*교실 문이 열린다.*" },
      { speaker: "민재", text: '"야, 어디 가?" *가방을 든다.*' },
      { speaker: "서윤", text: '"매점."' },
      { text: "*둘이 복도로 나간다.*\n*종이 울린다.*" },
    ]);
  });

  it("지문 뒤에 붙은 표시와 한 줄의 여러 표시도 나눈다", () => {
    assert.deepEqual(parseSpeakerMarkers('*문이 열린다.* @민재@ "왔어?" @서윤@ "응."'), [
      { text: "*문이 열린다.*" },
      { speaker: "민재", text: '"왔어?"' },
      { speaker: "서윤", text: '"응."' },
    ]);
  });

  it("표시만 있는 줄은 다음 줄에 적용한다", () => {
    assert.deepEqual(parseSpeakerMarkers('@민재@\n"잠깐만."\n*멈춰 선다.*'), [
      { speaker: "민재", text: '"잠깐만."' },
      { text: "*멈춰 선다.*" },
    ]);
  });

  it("본문의 골뱅이(@아이디·메일 주소)를 건너뛰고 바로 뒤의 진짜 표시를 읽는다", () => {
    const handle = '민재가 인스타 @minjae_01 계정에 사진을 올렸다. @민재@ "봤어?"';
    assert.deepEqual(parseSpeakerMarkers(handle), [
      { text: "민재가 인스타 @minjae_01 계정에 사진을 올렸다." },
      { speaker: "민재", text: '"봤어?"' },
    ]);
    assert.equal(stripSpeakerMarkers(handle), '민재가 인스타 @minjae_01 계정에 사진을 올렸다. "봤어?"');
    const mail = '답장은 help@areun.ai 로 보내 줘. @서윤@ "알겠어."';
    assert.deepEqual(parseSpeakerMarkers(mail), [{ text: "답장은 help@areun.ai 로 보내 줘." }, { speaker: "서윤", text: '"알겠어."' }]);
    assert.equal(stripSpeakerMarkers(mail), '답장은 help@areun.ai 로 보내 줘. "알겠어."');
    // 명단을 넘겨도 같다.
    const roster = speakerRoster(cast, "도재윤");
    assert.deepEqual(parseSpeakerMarkers(handle, roster), parseSpeakerMarkers(handle));
    assert.deepEqual(parseSpeakerMarkers(mail, roster), parseSpeakerMarkers(mail));
    // 아이디 두 개가 한 줄에 있어도 화자로 읽지 않는다.
    const two = "@minjae_01 이랑 @seoyun_02 가 맞팔했다. @둘이@ 친해 보인다.";
    assert.deepEqual(parseSpeakerMarkers(two, roster), [{ text: two }]);
    assert.equal(stripSpeakerMarkers(two, roster), two);
  });

  it("명단에 없는 이름은 대사 바로 앞(따옴표·줄 끝)에 쓴 것만 화자로 읽는다", () => {
    // 따옴표 앞: 큰따옴표·곡선 따옴표·낫표.
    for (const open of ['"', "“", "「", "『"]) {
      assert.deepEqual(parseSpeakerMarkers(`@점원@ ${open}어서 오세요.`), [{ speaker: "점원", text: `${open}어서 오세요.` }], open);
    }
    // 지문 앞이면 표시로 읽지 않는다.
    const prose = "@점원@ 은 고개를 숙였다.";
    assert.deepEqual(parseSpeakerMarkers(prose), [{ text: prose }]);
    assert.equal(stripSpeakerMarkers(prose), prose);
    // 공백 든 이름은 명단에 있어야 한다.
    const spaced = '@편의점 알바@ "봉투 필요하세요?"';
    assert.deepEqual(parseSpeakerMarkers(spaced), [{ text: spaced }]);
    assert.deepEqual(parseSpeakerMarkers(spaced, [{ name: "편의점 알바" }]), [{ speaker: "편의점 알바", text: '"봉투 필요하세요?"' }]);
  });

  it("명단(이름·별명·캐릭터 본인)에 있는 이름은 지문 앞이어도, 공백이 있어도 화자로 읽는다", () => {
    const roster = speakerRoster(cast, "도재윤");
    assert.deepEqual(parseSpeakerMarkers('@민재@ *가방을 든다.* "가자."', roster), [{ speaker: "민재", text: '*가방을 든다.* "가자."' }]);
    assert.deepEqual(parseSpeakerMarkers('@민재 선배@\n"잠깐만."\n*멈춰 선다.*', roster), [
      { speaker: "민재 선배", text: '"잠깐만."' },
      { text: "*멈춰 선다.*" },
    ]);
    assert.deepEqual(parseSpeakerMarkers("@도재윤@ 서버 패치 하느라 좀 늦었습니다.", roster), [{ speaker: "도재윤", text: "서버 패치 하느라 좀 늦었습니다." }]);
    assert.deepEqual(parseSpeakerMarkers("@KAI@ *손을 든다.*", roster), [{ speaker: "KAI", text: "*손을 든다.*" }]);
    assert.equal(stripSpeakerMarkers('@민재@ *가방을 든다.* "가자."\n@민재 선배@ 잠깐.', roster), '*가방을 든다.* "가자."\n잠깐.');
    // 명단을 넘기지 않으면 지문 앞 표시는 그대로 남는다.
    assert.equal(stripSpeakerMarkers('@민재@ *가방을 든다.* "가자."'), '@민재@ *가방을 든다.* "가자."');
    assert.deepEqual(speakerRoster(null), []);
    assert.deepEqual(speakerRoster(cast, "  "), cast);
  });

  it("메일 주소·골뱅이 하나·코드 블록 안은 표시로 읽지 않는다", () => {
    const mail = "문의는 help@areun.ai 로, 답장은 me@areun.ai 로 주세요.";
    assert.deepEqual(parseSpeakerMarkers(mail), [{ text: mail }]);
    assert.deepEqual(parseSpeakerMarkers("오후 3시 @ 옥상"), [{ text: "오후 3시 @ 옥상" }]);
    const fenced = '```\n@민재@ "상태창"\n```\n@서윤@ "봤어?"';
    assert.deepEqual(parseSpeakerMarkers(fenced), [{ text: '```\n@민재@ "상태창"\n```' }, { speaker: "서윤", text: '"봤어?"' }]);
  });

  it("표시를 빼면 대사와 지문만 남는다", () => {
    assert.equal(stripSpeakerMarkers('@민재@ "야."\n*웃는다.* @서윤@ "왜."\n@민재@\n"아니야."'), '"야."\n*웃는다.* "왜."\n"아니야."');
  });

  it("speakerMarker는 표시를 깨뜨리는 글자를 뺀다", () => {
    assert.equal(speakerMarker(" 민재 "), "@민재@");
    assert.equal(speakerMarker('민"재@'), "@민재@");
    assert.deepEqual(parseSpeakerMarkers(`${speakerMarker("민재")} "응."`), [{ speaker: "민재", text: '"응."' }]);
  });

  it("withSpeaker는 대사가 있는 줄마다 첫 따옴표 앞에 붙이고, 이미 표시가 있는 줄은 둔다", () => {
    assert.equal(withSpeaker('*문을 연다.* "왔어?"\n*웃는다.*\n"앉아."', "민재"), '*문을 연다.* @민재@ "왔어?"\n*웃는다.*\n@민재@ "앉아."');
    assert.equal(withSpeaker('@서윤@ "먼저 왔네."\n"그러게."', "민재"), '@서윤@ "먼저 왔네."\n@민재@ "그러게."');
    assert.equal(withSpeaker("서버 패치 하느라 좀 늦었습니다.", "민재"), "@민재@ 서버 패치 하느라 좀 늦었습니다.");
    assert.equal(withSpeaker("", "민재"), "");
    assert.equal(withSpeaker('@서윤@\n\n"어서 와."\n「앉아.」', "민재"), '@서윤@\n\n"어서 와."\n@민재@ 「앉아.」');
    // 붙인 표시는 다시 붙이지 않는다 (붙이는 이름은 늘 명단에 있는 것으로 본다).
    const once = withSpeaker("서버 패치 하느라 좀 늦었습니다.", "민재");
    assert.equal(withSpeaker(once, "민재"), once);
    // 제작자가 지문 앞에 적은 표시도 명단을 넘기면 알아보고 그 줄에 또 붙이지 않는다.
    const authored = '@서윤@ *웃으며* "먼저 왔네."';
    assert.equal(withSpeaker(authored, "민재", speakerRoster(cast)), authored);
    // 본문의 골뱅이는 표시가 아니므로 대사 앞에 붙인다.
    assert.equal(withSpeaker('*@minjae_01 계정을 본다.* "이게 뭐야?"', "민재"), '*@minjae_01 계정을 본다.* @민재@ "이게 뭐야?"');
  });
});

describe("이름이 빠진 대사의 자리 채우기 (withUnknownSpeakers, 모델 입력 전용)", () => {
  it("표시 없이 시작하는 대사 줄에만 @미상@을 붙인다", () => {
    assert.equal(
      withUnknownSpeakers('*문이 열린다.*\n\n"왔어?"\n\n그는 웃었다.\n\n  “앉아.”\n「응」'),
      '*문이 열린다.*\n\n@미상@ "왔어?"\n\n그는 웃었다.\n\n  @미상@ “앉아.”\n@미상@ 「응」',
    );
  });

  it("이름이 있는 대사, 문장 속 인용, 태그, 코드 블록은 글자까지 그대로 둔다", () => {
    for (const text of [
      '<status date="5월 2일" location="학생회실"/>\n*창밖을 본다.*\n\n@민재@ "왔어?"\n\n@처음 보는 점원@ "어서 오세요."',
      '@서윤@\n"매점."',
      '"출입 금지"라고 적힌 문을 민다.\n그는 "응"이라고 답했다.',
      '```\n"상태": 좋음\n"왔어?"\n```',
      '<hud hp="30"/>',
      '"닫히지 않은 대사',
      "",
    ]) {
      assert.equal(withUnknownSpeakers(text), text, text);
    }
  });

  it("두 번 적용해도 같고, 화면의 파서가 표시로 읽는다", () => {
    const once = withUnknownSpeakers('"왔어?"\n\n@민재@ "어디 가?"\n"빨리 와."');
    assert.equal(withUnknownSpeakers(once), once);
    assert.deepEqual(parseSpeakerMarkers(once).map((s) => s.speaker), ["미상", "민재", "미상"]);
  });
});

describe("화자·시작 장면 인물 찾기", () => {
  it("카드가 있는 화자는 별명으로 불려도 공식 이름과 얼굴을 돌려준다", () => {
    const images = [{ id: "img-a", url: "/a.webp" }];
    assert.deepEqual(resolveCastSpeaker("민재 선배", cast, images), { name: "민재", memberId: "a", imageUrl: "/a.webp" });
    // 잠긴 비공개 에셋처럼 넘겨받은 목록에 없으면 얼굴 없이 이름만.
    assert.deepEqual(resolveCastSpeaker("민재", cast, []), { name: "민재", memberId: "a" });
    assert.deepEqual(resolveCastSpeaker("서윤", cast, images), { name: "서윤", memberId: "b" });
    assert.deepEqual(resolveCastSpeaker(" 편의점 알바 ", cast, images), { name: "편의점 알바" });
  });

  it("시작 장면 인물은 명단 순서이고 첫 대사 화자를 늘 포함한다", () => {
    assert.deepEqual(
      openingCast({ castIds: ["c", "a"], firstSpeakerId: "b" }, cast).members.map((m) => m.name),
      ["민재", "서윤", "Kai"],
    );
    assert.equal(openingCast({ castIds: ["c"], firstSpeakerId: "b" }, cast).speaker?.name, "서윤");
    assert.deepEqual(openingCast({ castIds: ["gone"], firstSpeakerId: "gone" }, cast), { members: [] });
    assert.deepEqual(openingCast(null, cast), { members: [] });
  });

  it("카드 글자 수는 긴 설정 세 칸의 합이다", () => {
    assert.equal(castCardChars(member("x", "민재", { profile: " 가나다 ", speech: "라마", relations: "바" })), 6);
    assert.equal(castCardChars(member("x", "민재", { role: "역할은 세지 않는다" })), 0);
  });
});

describe("답변의 상태 태그 cast", () => {
  const raw = '<status date="5월 2일" location="학생회실" emotion="기본" cast="서윤, 민재 선배, 지나가던 행인" photo="사진"/>\n@민재@ "왔어?"';

  it("작품의 인물 카드를 넘기면 명단의 공식 이름으로 맞추고 명단에 없는 이름은 버린다 (저장용)", () => {
    const { meta, body } = parseAssistantText(raw, { cast });
    assert.deepEqual(meta, { date: "5월 2일", location: "학생회실", emotion: "기본", cast: ["민재", "서윤"], photo: "사진" });
    assert.equal(body, '@민재@ "왔어?"');
    assert.deepEqual(parseAssistantText('<status date="" location="" emotion="" cast=""/>\n본문', { cast }).meta.cast, []);
    assert.deepEqual(parseAssistantText('<status date="" location="" emotion="" cast="없음"/>\n본문', { cast }).meta.cast, []);
  });

  it("태그에 cast가 없으면 meta.cast도 없다 (빈 장면과 구분한다)", () => {
    assert.equal("cast" in parseAssistantText('<status date="" location="" emotion="기본"/>\n본문', { cast }).meta, false);
    assert.equal("cast" in parseAssistantText("태그 없는 답변", { cast }).meta, false);
  });

  it("인물 카드가 없는 작품(빈 목록)은 모델이 cast를 써도 저장하지 않는다", () => {
    assert.deepEqual(parseAssistantText(raw, { cast: [] }).meta, { date: "5월 2일", location: "학생회실", emotion: "기본", photo: "사진" });
  });

  it("인물 카드를 넘기지 않으면(화면·선택 엔진) 모델이 쓴 이름 그대로 읽는다", () => {
    assert.deepEqual(parseAssistantText(raw).meta.cast, ["서윤", "민재 선배", "지나가던 행인"]);
    assert.deepEqual(parseAssistantText(raw, { cast: null }).meta.cast, ["서윤", "민재 선배", "지나가던 행인"]);
  });

  it("statusTag는 meta.cast가 있을 때만 cast를 붙이고(빈 장면은 cast=\"\"), 다시 읽어도 같다", () => {
    assert.equal(statusTag({ date: "5월 2일", location: "학생회실", emotion: "기본" }), '<status date="5월 2일" location="학생회실" emotion="기본"/>');
    assert.equal(statusTag({ date: "", location: "", emotion: "기본", cast: [] }), '<status date="" location="" emotion="기본" cast=""/>');
    const tag = statusTag({ date: "5월 2일", location: "학생회실", emotion: "기본", cast: ["민재", "서윤"], photo: "사진" });
    assert.equal(tag, '<status date="5월 2일" location="학생회실" emotion="기본" cast="민재,서윤" photo="사진"/>');
    assert.deepEqual(parseAssistantText(`${tag}\n본문`, { cast }).meta.cast, ["민재", "서윤"]);
    assert.equal(statusLineOf(`${tag}\n본문`), `${tag}\n`);
  });

  it("인물 카드가 있는 작품은 화자 표시를 본문 글자 수에서 뺀다 (없는 작품의 글자 수는 지금과 같다)", () => {
    const text = '<status emotion="기본" cast="민재"/>\n@민재@ "안녕"\n*웃는다*';
    assert.equal(bodyChars(text, undefined, { speakerMarkers: true }), bodyChars('"안녕"\n*웃는다*'));
    assert.equal(bodyChars(text), bodyChars('@민재@ "안녕"\n*웃는다*'));
    assert.ok(bodyChars(text) > bodyChars(text, undefined, { speakerMarkers: true }));
    // 명단을 넘기면 지문 앞에 쓴 표시도 뺀다.
    const action = '<status emotion="기본" cast="민재"/>\n@민재@ *웃는다* "안녕"';
    assert.equal(bodyChars(action, undefined, { speakerMarkers: true, speakerRoster: speakerRoster(cast) }), bodyChars('*웃는다* "안녕"'));
    assert.equal(bodyChars(action, undefined, { speakerMarkers: true }), bodyChars(action));
  });
});

describe("캐릭터 소개 화면의 등장인물", () => {
  it("이름·한 줄 역할·얼굴 이미지 ID만 내보내고 카드 본문·별명·키워드는 내보내지 않는다", () => {
    const cast = [
      member("a", "민재", {
        aliases: ["재"],
        keywords: ["학생회실"],
        role: "학생회장",
        profile: "비밀 설정",
        speech: "비밀 말투",
        relations: "비밀 관계",
        imageId: "img1",
        pinned: true,
      }),
      member("b", "서윤", { role: "부회장" }),
      member("c", "  "),
    ];
    const shown = publicCast(cast);
    assert.deepEqual(shown, [
      { id: "a", name: "민재", role: "학생회장", imageId: "img1" },
      { id: "b", name: "서윤", role: "부회장" },
    ]);
    assert.ok(!JSON.stringify(shown).includes("비밀"));
    assert.deepEqual(publicCast(null), []);
  });
});

describe("말풍선 밖으로 나가는 글 (복사·저장·요약)", () => {
  it("표시를 `이름: ` 으로 바꾸고 표시만 있는 줄은 다음 줄 앞에 붙인다", () => {
    const text = ['*문이 열린다.*', "", '@민재@ "어디 가?" *가방을 든다.*', "@서윤@", "", '"매점."', '*웃는다.* @재@ "같이 가."', "```", '@민재@ "코드"', "```"].join("\n");
    assert.equal(
      speakerMarkersToNames(text),
      ['*문이 열린다.*', "", '민재: "어디 가?" *가방을 든다.*', "", '서윤: "매점."', '*웃는다.* 재: "같이 가."', "```", '@민재@ "코드"', "```"].join("\n"),
    );
    // 별명은 공식 이름으로 (명단에 없는 조연은 쓴 그대로), 인물 카드가 없는 작품은 글 그대로다.
    assert.equal(castNamedText('@재@ "가자." @행인@ "비켜요."', cast), '민재: "가자." 행인: "비켜요."');
    assert.equal(castNamedText('@김 민수@ "응."', [], "서하", "김 민수"), '김 민수: "응."');
    assert.equal(castNamedText('@재@ "가자."', []), '@재@ "가자."');
    assert.equal(speakerMarkersToNames("메일은 a@b.com 이에요"), "메일은 a@b.com 이에요");
  });

  it("'윤'과 '윤서'는 각자 공식 이름으로 바뀐다", () => {
    const overlap = [member("y1", "윤서"), member("y2", "윤", { aliases: ["윤이"] })];
    assert.equal(castNamedText('@윤@ "하나" @윤서@ "둘" @윤이@ "셋"', overlap), '윤: "하나" 윤서: "둘" 윤: "셋"');
  });

  it("표시 찾기·나누기·쓰는 중인 표시 떼기", () => {
    assert.equal(hasSpeakerMarker('*웃는다.* @민재@ "안녕"'), true);
    assert.equal(hasSpeakerMarker("```\n@민재@ 코드\n```"), false);
    assert.equal(hasSpeakerMarker("a@b.com"), false);
    // 렌더러는 줄 전체로 정해 고정한 표시만 읽는다 (encodeSpeakerMarks).
    assert.deepEqual(splitSpeakerMarks(encodeSpeakerMarks('*a* @민재@ "b"')), ["*a* ", { speaker: "민재" }, '"b"']);
    assert.deepEqual(splitSpeakerMarks('*a* @민재@ "b"'), ['*a* @민재@ "b"']);
    assert.deepEqual(splitSpeakerMarks("표시 없음"), ["표시 없음"]);
    assert.equal(dropPartialSpeakerMarker('"안녕"\n@민'), '"안녕"\n');
    assert.equal(dropPartialSpeakerMarker('"안녕" @'), '"안녕" ');
    assert.equal(dropPartialSpeakerMarker('"안녕" @민재@'), '"안녕" @민재@');
    assert.equal(dropPartialSpeakerMarker("메일 a@b"), "메일 a@b");
  });
});

describe("화자 명단으로 읽기 (렌더러·복사·요약)", () => {
  const roster = speakerRoster(cast, "하준");

  it("렌더러용 고정: 명단에 있으면 지문 앞·공백 든 이름도, 메일·아이디·인라인 코드는 그대로", () => {
    const enc = (t: string, r = roster) => splitSpeakerMarks(encodeSpeakerMarks(t, r));
    assert.deepEqual(enc('@민재@ *고개를 든다* "대사"'), [{ speaker: "민재" }, '*고개를 든다* "대사"']);
    assert.deepEqual(enc('@민재@ *고개를 든다* "대사"', []), ['@민재@ *고개를 든다* "대사"']);
    assert.deepEqual(enc('@민재 선배@ *웃는다* "응"'), [{ speaker: "민재 선배" }, '*웃는다* "응"']);
    assert.deepEqual(enc('@민재 선배@ "응"', []), ['@민재 선배@ "응"']);
    assert.deepEqual(enc('@minjae_01 말고 help@areun.ai @서윤@ "응"'), ["@minjae_01 말고 help@areun.ai ", { speaker: "서윤" }, '"응"']);
    assert.deepEqual(enc('"`@민재@` 코드"'), ['"`@민재@` 코드"']);
    assert.deepEqual(enc("```\n@민재@ \"코드\"\n```"), ["```\n@민재@ \"코드\"\n```"]);
    // 되돌리면 원문과 같다.
    const text = '*웃는다.* @재@ "가자."\n@서윤@\n"응" help@areun.ai';
    assert.equal(decodeSpeakerMarks(encodeSpeakerMarks(text, roster)), text);
  });

  it("복사·요약도 같은 명단으로: 지문 앞 표시도 이름으로, 명단 없으면 대사 바로 앞만", () => {
    assert.equal(speakerMarkersToNames('@민재@ *고개를 든다* "대사"', undefined, roster), '민재: *고개를 든다* "대사"');
    assert.equal(speakerMarkersToNames('@민재@ *고개를 든다* "대사"'), '@민재@ *고개를 든다* "대사"');
    assert.equal(castNamedText('@재@ *웃는다* "가자." @하준@ "응"', cast, "하준"), '민재: *웃는다* "가자." 하준: "응"');
    assert.equal(castNamedText('@minjae_01 계정이야. @재@ "가자."', cast, "하준"), '@minjae_01 계정이야. 민재: "가자."');
    assert.equal(hasSpeakerMarker('@민재@ *고개를 든다*', roster), true);
    assert.equal(hasSpeakerMarker('@민재@ *고개를 든다*'), false);
  });
});

describe("대화 화면의 화자 찾기", () => {
  const images = [
    { id: "cover", url: "/cover.webp" },
    { id: "img-a", url: "/a.webp" },
    { id: "sy-1", url: "/sy.webp", castId: "b" },
  ];
  const resolve = speakerResolver({ mainName: "하준", cast, images });

  it("본인 이름은 null(본인 말풍선), 카드 인물은 공식 이름·얼굴, 조연은 이름만", () => {
    assert.equal(resolve("하준"), null);
    assert.equal(resolve(" 하준 "), null);
    assert.deepEqual(resolve("민재 선배"), { name: "민재", memberId: "a", imageUrl: "/a.webp" });
    // 카드에 얼굴을 고르지 않았으면 그 인물로 분류한 에셋을 얼굴로 쓴다.
    assert.deepEqual(resolve("서윤"), { name: "서윤", memberId: "b", imageUrl: "/sy.webp" });
    assert.deepEqual(resolve("편의점 알바"), { name: "편의점 알바" });
    assert.equal(resolve("민재"), resolve("민재"));
  });

  it("잠긴 비공개 에셋(넘겨받지 않은 이미지)은 얼굴로 쓰지 않는다", () => {
    const locked = speakerResolver({ mainName: "하준", cast, images: [images[0]] });
    assert.deepEqual(locked("서윤"), { name: "서윤", memberId: "b" });
    assert.deepEqual(locked("민재"), { name: "민재", memberId: "a" });
  });

  it("'윤'과 '윤서'를 섞지 않는다", () => {
    const overlap = [member("y1", "윤서"), member("y2", "윤")];
    const r = speakerResolver({ mainName: "하준", cast: overlap, images: [] });
    assert.equal(r("윤")?.memberId, "y2");
    assert.equal(r("윤서")?.memberId, "y1");
  });
});

describe("대화 저장(텍스트) 화자 줄 (speakerTranscript)", () => {
  const roster = speakerRoster([{ name: "서준", aliases: ["준이"] }], "한별");
  const rename = (name: string) => (name === "준이" ? "서준" : name);

  it("화자 표시가 있으면 메시지 앞에 이름을 다시 붙이지 않고 줄마다 한 사람만 보인다", () => {
    assert.equal(
      speakerTranscript('*문이 열린다.* @한별@ "어서 와!" @서준@ "또 왔네."', "한별", rename, roster),
      '*문이 열린다.*\n한별: "어서 와!"\n서준: "또 왔네."',
    );
  });

  it("별명 표시는 공식 이름으로, 표시만 있는 줄은 다음 줄에 붙인다", () => {
    assert.equal(speakerTranscript('@준이@\n"왔어?"', "한별", rename, roster), '서준: "왔어?"');
  });

  it("화자 표시가 없으면 이전처럼 기본 이름을 앞에 붙인다", () => {
    assert.equal(speakerTranscript('*웃는다.* "안녕."', "한별", rename, roster), '한별: *웃는다.* "안녕."');
    assert.equal(speakerTranscript("메일은 help@areun.ai", "한별", rename, roster), "한별: 메일은 help@areun.ai");
  });
});

describe("첫 대사 화자 후보 (firstSpeakerOptions)", () => {
  const cast = [
    { id: "a", name: "민재" },
    { id: "b", name: "서윤" },
    { id: "c", name: "  " },
    { id: "d", name: "도윤" },
  ];

  it("시작 장면 등장인물 중 이름 있는 인물만 명단 순서로", () => {
    assert.deepEqual(
      firstSpeakerOptions({ castIds: ["d", "a", "c"] }, cast).map((m) => m.id),
      ["a", "d"],
    );
  });

  it("장면 인물을 고르지 않으면 후보가 없다 (캐릭터 본인만 고를 수 있다)", () => {
    assert.deepEqual(firstSpeakerOptions({}, cast), []);
    assert.deepEqual(firstSpeakerOptions(null, cast), []);
  });

  it("이미 고른 화자는 장면 인물로 본다 (본 채팅의 첫 장면과 같다)", () => {
    assert.deepEqual(
      firstSpeakerOptions({ castIds: ["a"], firstSpeakerId: "b" }, cast).map((m) => m.id),
      ["a", "b"],
    );
  });
});

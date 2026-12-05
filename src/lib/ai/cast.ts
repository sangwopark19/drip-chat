import type { CastMember, StartingScenario } from "@/db/schema";
import { castCardChars, castKey, findCastMember, openingCast } from "@/lib/cast-format";
import { parseAssistantText } from "@/lib/chat-format";
import {
  CAST_OPENING_TURNS,
  CAST_PRIORITY,
  CAST_SCENE_LOOKBACK,
  CAST_TURN_MAX_CARDS,
  CAST_TURN_MAX_CHARS,
  LOREBOOK_SCAN_MESSAGES,
} from "@/lib/config";

/*
 * 인물 카드 고르기 (본 채팅 lib/chat/context.ts와 채팅 테스트 api/characters/preview가 같은 함수를 쓴다. 순수 함수).
 *
 * 명단(이름·별명·한 줄 역할)은 시스템 프롬프트에 늘 들어가고(castRosterSection), 카드 본문은 지금 장면에 필요한 인물만
 * 턴 예산(CAST_TURN_MAX_CARDS·CAST_TURN_MAX_CHARS) 안에서 고른다(selectCast). 로어북과는 따로 세고 요금에 들어가지 않는다.
 */

type Turn = { role: "user" | "assistant"; content: string };

export type CastReason = (typeof CAST_PRIORITY)[number];
/** 불러오지 못한 까닭: 카드 수 예산 · 글자 수 예산 · 카드 본문이 비어 명단만으로 충분함 */
export type CastDrop = "count" | "chars" | "empty";

export type CastTrace = {
  id: string;
  name: string;
  /** 이번 턴에 이 인물이 걸린 까닭 (여러 개면 가장 앞선 것). 걸리지 않았으면 null */
  reason: CastReason | null;
  /** 걸린 이름·별명·키워드 (user·recent·keyword) */
  match?: string;
  /** 카드 본문을 프롬프트에 넣었는지 */
  loaded: boolean;
  /** 카드 본문 글자 수 */
  chars: number;
  /** 걸렸지만 넣지 못한 까닭 */
  dropped?: CastDrop;
};

export type CastBudget = { maxCards: number; maxChars: number };
export type CastSelection = { loaded: CastMember[]; trace: CastTrace[] };

/** 채팅 테스트 화면에 보여 주는 까닭 */
export const CAST_REASON_LABELS: Record<CastReason, string> = {
  pinned: "항상 불러오기",
  opening: "시작 장면",
  scene: "장면에 있음",
  user: "방금 언급",
  recent: "최근 언급",
  keyword: "키워드",
};

/* ───────── 이름 찾기 ───────── */

const HANGUL = /[가-힣]/;
const LATIN = /[a-z0-9]/;

/**
 * 이름 바로 뒤에 붙어도 그 인물로 보는 조사·호칭. '윤이', '윤이가', '윤 씨', '윤아'는 윤이고 '윤리', '윤기'는 아니다.
 * 한 글자 이름에도 쓰는 좁은 목록이라, 낱말을 만들기 쉬운 한 글자 어미(지·고·면·니·다)는 넣지 않았다.
 */
const NAME_SUFFIXES = [
  "이", "가", "은", "는", "을", "를", "의", "에", "와", "과", "도", "만", "로", "으로",
  "에게", "에게서", "한테", "한테서", "께", "께서", "에서", "부터", "까지", "처럼", "보다", "랑", "이랑", "하고",
  "이나", "이든", "이며", "마저", "조차", "밖에", "뿐", "이라고", "이라는", "이란", "이야", "아", "야", "이여",
  "이다", "이었다", "였다", "이에요", "예요", "입니다", "이네", "이지", "이고", "이면", "이니", "이니까", "들", "네",
  "씨", "님", "군", "양", "형", "누나", "오빠", "언니", "선배", "후배", "쌤", "선생", "선생님",
].sort((a, b) => b.length - a.length);

/** 조사·호칭 몇 개(최대 limit개)를 이어 붙인 말인가 (이+가, 선배+님+이) */
function isSuffixRun(run: string, suffixes: readonly string[], limit: number, depth = 0): boolean {
  if (!run) return true;
  // 높임 '요'는 조사·호칭 뒤에서만 받는다 (윤이는요·윤은요 ✓, 민요·수요일 ✗).
  if (depth > 0 && run === "요") return true;
  if (depth >= limit) return false;
  return suffixes.some((s) => run.startsWith(s) && isSuffixRun(run.slice(s.length), suffixes, limit, depth + 1));
}

/**
 * 사람 이름의 끝 글자로 흔한 글자 (민재 + 희 = 민재희). 이름 뒤에 그대로 붙는 조사·어미·호칭과 겹치는 글자(은·아·인·나·라·랑·지·형…)와
 * 띄어 쓰지 않은 문장에서 이름 바로 뒤에 흔히 오는 글자(안·해·한·온·운…)는 뺐다: '민재인가', '민재안와'를 놓치지 않는 쪽을 골랐다.
 */
const NAME_FINALS = new Set(
  "희영수진현준우민호연원윤서빈경정미숙순석철훈혁성환린리솔율람별주선승재태기용규식섭욱범건걸국근길동명문복봉상열엽옥완웅익종찬창채천춘택평표필학헌홍화효겸결담슬봄름늘빛솜설실균덕락렬룡묵삼탁흠권혜",
);

/** 더 긴 이름(민재희) 뒤에 오는 말: 조사·호칭과 받침 없는 이름 뒤의 서술 어미 (민재희다·민재희라고·민재희였어) */
const LONGER_NAME_TAILS = [
  ...NAME_SUFFIXES,
  "다", "지", "고", "면", "니", "니까", "나", "든", "며", "여", "요", "죠", "래", "냐", "라", "라고", "라는", "란", "라니", "라면", "라서", "라도",
  "인", "인데", "인가", "인지", "임", "일", "일까", "엔", "였", "이었", "어", "어요", "는데", "던", "던데", "구나", "군요", "거든", "잖아", "잖아요", "더라",
].sort((a, b) => b.length - a.length);

/**
 * 두 글자 이상 이름 뒤에 이어진 한글(run)이 그 이름을 더 긴 다른 사람 이름으로 만드는가.
 * 이름 끝 글자 하나가 더 붙고 그 뒤가 비었거나 조사·호칭·어미면 다른 이름이다: 민재희, 민재희가, 민재희 선배, 민재희라는
 * (명단에 민재희가 있으면 긴 이름을 먼저 찾아 그쪽에 걸린다).
 * 그 밖은 그 인물로 센다. 조사·호칭·어미가 바로 붙은 말(민재가·민재였잖아·민재인가)과 띄어 쓰지 않은 문장(민재어디갔어·민재엄마가·민재왔네)이
 * 여기에 든다. 조사·어미 목록에 맞는 말만 받으면 대화에서 흔한 붙여 쓴 말을 놓쳐, 긴 이름으로 보이는 꼴만 골라 뺀다.
 */
function isLongerName(run: string) {
  return NAME_FINALS.has(run[0]) && isSuffixRun(run.slice(1), LONGER_NAME_TAILS, 4);
}

/** 이름 앞에 붙여 부르는 성 (인구가 많은 한 글자 성과 두 글자 성) */
const SURNAMES = new Set(
  "김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민류나진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용",
);
const LONG_SURNAMES = new Set(["남궁", "황보", "제갈", "선우", "독고", "사공", "서문", "동방"]);

/** 이름 바로 앞에 성만 붙었는가: 김민재, 남궁민재 (성 앞은 한글이 아니어야 한다: 박김민재 ✗) */
function hasSurnameBefore(hay: string, at: number) {
  const free = (i: number) => i < 0 || !HANGUL.test(hay[i]);
  if (SURNAMES.has(hay[at - 1]) && free(at - 2)) return true;
  return at >= 2 && LONG_SURNAMES.has(hay.slice(at - 2, at)) && free(at - 3);
}

/**
 * 찾은 자리가 낱말 경계에 맞는가.
 * - 왼쪽: 한글 이름 앞에 한글이 붙어 있으면 다른 낱말의 일부로 본다(소윤 ≠ 윤, 부회장 ≠ 회장). 두 글자 이상인 공식 이름(official)은
 *   앞에 성 한 마디만 붙은 것을 받는다(김민재 = 민재). 한 글자 이름과 별명은 받지 않는다. 영문·숫자 이름도 앞에 영문·숫자가 붙으면 아니다.
 * - 오른쪽: 한 글자 한글 이름은 뒤가 비었거나 조사·호칭일 때만(윤이 ✓, 윤리 ✗). 두 글자 이상 한글 이름은 한 글자가 더 붙어
 *   더 긴 이름이 되는 꼴만 뺀다(isLongerName: 민재희가 ✗). 영문·숫자로 끝나는 이름은 뒤에 영문·숫자가 이어지지 않을 때만.
 */
function atBoundary(hay: string, at: number, end: number, official: boolean) {
  const first = hay[at];
  const last = hay[end - 1];
  const before = hay[at - 1] ?? "";
  const after = hay[end] ?? "";
  const long = end - at > 1;
  if (HANGUL.test(first) && HANGUL.test(before) && !(official && long && hasSurnameBefore(hay, at))) return false;
  if (LATIN.test(first) && LATIN.test(before)) return false;
  if (LATIN.test(last) && LATIN.test(after)) return false;
  if (!HANGUL.test(last)) return true;
  let stop = end;
  while (stop < hay.length && HANGUL.test(hay[stop])) stop++;
  const run = hay.slice(end, stop);
  return long ? !isLongerName(run) : isSuffixRun(run, NAME_SUFFIXES, 3);
}

/**
 * 글에 이름·별명이 나온 인물 (인물 ID → 걸린 이름).
 * 긴 이름부터 찾고 찾은 자리는 가려, '윤서'가 나온 자리에서 '윤'을 다시 세지 않는다. 캐릭터 본인 이름(mainName)도 먼저 가린다.
 */
export function findCastMentions(text: string, cast: readonly CastMember[], mainName = ""): Map<string, string> {
  const found = new Map<string, string>();
  const hay = text.normalize("NFC").toLowerCase();
  if (!hay.trim() || !cast.length) return found;
  /** official: 공식 이름(성을 붙여 부를 수 있다). 별명은 아니다 */
  const terms: { key: string; term: string; id: string | null; official: boolean }[] = [];
  if (castKey(mainName)) terms.push({ key: castKey(mainName), term: mainName, id: null, official: true });
  for (const member of cast) {
    [member.name, ...member.aliases].forEach((term, i) => {
      if (castKey(term)) terms.push({ key: castKey(term), term: term.trim(), id: member.id, official: i === 0 });
    });
  }
  // sort는 안정 정렬이라 길이가 같으면 캐릭터 본인 → 명단 순서 → 이름 → 별명 순서가 남는다.
  terms.sort((a, b) => b.key.length - a.key.length);
  const masked = new Uint8Array(hay.length);
  for (const { key, term, id, official } of terms) {
    let from = 0;
    for (;;) {
      const at = hay.indexOf(key, from);
      if (at < 0) break;
      const end = at + key.length;
      from = at + 1;
      if (masked.subarray(at, end).some(Boolean) || !atBoundary(hay, at, end, official)) continue;
      masked.fill(1, at, end);
      from = end;
      if (id && !found.has(id)) found.set(id, term);
    }
  }
  return found;
}

/** 글에 든 키워드 (로어북처럼 부분 일치) */
function matchedKeyword(text: string, member: CastMember) {
  return member.keywords.find((k) => castKey(k) && text.includes(castKey(k)));
}

/* ───────── 고르기 ───────── */

/**
 * 직전 답변이 밝힌 장면 인물 이름. 기록에 든 답변 원문의 상태 태그(cast="…")를 먼저 읽고, 가장 최근 답변에서 못 읽으면
 * 저장된 meta.cast(fallback)를 쓴다. 그 답변이 cast를 빠뜨렸으면 CAST_SCENE_LOOKBACK개 답변까지 거슬러 올라간다.
 */
function sceneNames(history: readonly Turn[], fallback?: readonly string[]) {
  let seen = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role !== "assistant") continue;
    const declared = parseAssistantText(history[i].content).meta.cast;
    if (declared) return declared;
    if (seen === 0 && fallback) return [...fallback];
    if (++seen >= CAST_SCENE_LOOKBACK) break;
  }
  return fallback ? [...fallback] : [];
}

export type CastSelectInput = {
  cast: readonly CastMember[] | null | undefined;
  /** 모델에 보낼 대화 (기록 안에 대화 시작점이 있으면 첫 장면 포함, 새 사용자 메시지가 마지막) */
  history: readonly Turn[];
  /** 이 방의 시작 설정 (시작 장면 등장인물·첫 대사 화자) */
  scenario?: Pick<StartingScenario, "castIds" | "firstSpeakerId"> | null;
  /** 대화 시작점이 기록 안에 있는가. 첫 CAST_OPENING_TURNS턴 동안만 시작 장면 인물을 불러온다 */
  fromStart?: boolean;
  /** 가장 최근 답변에 저장된 meta.cast (기록 원문의 상태 태그에서 못 읽을 때 쓴다) */
  sceneCast?: readonly string[] | null;
  /** 캐릭터 본인 이름: 인물 이름과 겹치는 자리를 먼저 가린다 */
  mainName?: string;
  /** 고정 상태창을 켠 작품인가. 켰으면 로어북처럼 캐릭터 답변 끝의 상태창 태그를 빼고 이름·키워드를 찾는다 */
  statusWindow?: boolean;
  budget?: Partial<CastBudget>;
  priority?: readonly CastReason[];
};

/**
 * 이번 턴에 카드 본문을 넣을 인물을 고른다.
 * 순서(CAST_PRIORITY): 항상 불러오기 → 시작 장면 인물(첫 턴들) → 방금 사용자 메시지에 나온 이름·별명 → 직전 답변이 밝힌 장면 인물
 * → 최근 메시지에 나온 이름·별명 → 키워드. 같은 순위에서는 방금 사용자가 부른 인물, 그다음 제작자가 정한 명단 순서다.
 * 사용자가 이번 턴에 직접 부른 인물이 그 턴에 가장 필요한 카드라 장면 인물보다 먼저 넣는다: 장면에 인물이 많아 예산이 차도
 * 방금 부른 장면 밖 인물의 카드는 빠지지 않고, 밀려난 장면 인물은 명단 한 줄과 최근 대화로 이어 간다.
 * 카드 수·글자 수 예산이 찰 때까지 채우고, 넘친 인물은 까닭과 함께 trace에 남긴다(명단에는 늘 남아 있다).
 */
export function selectCast(input: CastSelectInput): CastSelection {
  const cast = input.cast ?? [];
  if (!cast.length) return { loaded: [], trace: [] };
  const priority = input.priority ?? CAST_PRIORITY;
  const maxCards = input.budget?.maxCards ?? CAST_TURN_MAX_CARDS;
  const maxChars = input.budget?.maxChars ?? CAST_TURN_MAX_CHARS;

  const last = input.history.at(-1);
  const userText = last?.role === "user" ? last.content : "";
  const recentText = input.history
    .slice(-LOREBOOK_SCAN_MESSAGES)
    .map((t) => (t.role === "assistant" ? parseAssistantText(t.content, { statusWindow: input.statusWindow }).body : t.content))
    .join("\n");
  const userMentions = findCastMentions(userText, cast, input.mainName);
  const recentMentions = findCastMentions(recentText, cast, input.mainName);
  const recentKey = recentText.normalize("NFC").toLowerCase();

  const userTurns = input.history.filter((t) => t.role === "user").length;
  const opening = new Set(
    input.fromStart && userTurns <= CAST_OPENING_TURNS ? openingCast(input.scenario, cast).members.map((m) => m.id) : [],
  );
  const scene = new Set(
    sceneNames(input.history, input.sceneCast ?? undefined)
      .map((name) => findCastMember(cast, name)?.id)
      .filter((id) => id !== undefined),
  );

  const picked = cast.map((member, index) => {
    const keyword = matchedKeyword(recentKey, member);
    const hits: Partial<Record<CastReason, string | true>> = {
      ...(member.pinned ? { pinned: true } : {}),
      ...(opening.has(member.id) ? { opening: true } : {}),
      ...(scene.has(member.id) ? { scene: true } : {}),
      ...(userMentions.has(member.id) ? { user: userMentions.get(member.id) } : {}),
      ...(recentMentions.has(member.id) ? { recent: recentMentions.get(member.id) } : {}),
      ...(keyword ? { keyword } : {}),
    };
    const reason = priority.find((r) => hits[r] !== undefined) ?? null;
    const match = reason && typeof hits[reason] === "string" ? (hits[reason] as string) : undefined;
    return { member, index, reason, match, rank: reason ? priority.indexOf(reason) : -1, direct: userMentions.has(member.id) };
  });

  const order = picked
    .filter((p) => p.reason)
    .sort((a, b) => a.rank - b.rank || Number(b.direct) - Number(a.direct) || a.index - b.index);
  const loaded = new Set<string>();
  const dropped = new Map<string, CastDrop>();
  let chars = 0;
  for (const { member } of order) {
    const size = castCardChars(member);
    if (!size) dropped.set(member.id, "empty");
    else if (loaded.size >= maxCards) dropped.set(member.id, "count");
    else if (chars + size > maxChars) dropped.set(member.id, "chars");
    else {
      loaded.add(member.id);
      chars += size;
    }
  }

  return {
    // 카드는 고른 순서가 아니라 명단 순서로 넣는다 (같은 장면이면 턴이 바뀌어도 같은 글이 된다).
    loaded: cast.filter((m) => loaded.has(m.id)),
    trace: picked.map(({ member, reason, match }) => ({
      id: member.id,
      name: member.name,
      reason,
      ...(match ? { match } : {}),
      loaded: loaded.has(member.id),
      chars: castCardChars(member),
      ...(dropped.has(member.id) ? { dropped: dropped.get(member.id) } : {}),
    })),
  };
}

/* ───────── 프롬프트 글 ───────── */

/** 명단 한 줄: - 민재 (별명: 재, 민재 선배): 학생회장 */
function rosterLine(member: CastMember, fill: (t: string) => string) {
  const aliases = member.aliases.map((a) => a.trim()).filter(Boolean);
  const head = `- ${member.name.trim()}${aliases.length ? ` (별명: ${aliases.join(", ")})` : ""}`;
  const role = member.role.trim();
  return role ? `${head}: ${fill(role)}` : head;
}

/**
 * 시스템 프롬프트의 '# 등장인물 목록'. 인물 수와 관계없이 전원을 넣는다 (대화 중 바뀌지 않아 캐시에 남는다).
 * where: 불러온 카드 본문이 붙는 곳을 모델에게 알려 주는 말.
 */
export function castRosterSection(cast: readonly CastMember[], fill: (t: string) => string, where: string) {
  return [
    "# 등장인물 목록",
    `이 이야기에 나오는 인물의 명단이다. 지금 장면에 있거나 방금 언급된 인물의 자세한 설정은 ${where}의 '이번 장면 인물'에 따로 붙는다. 자세한 설정이 붙지 않은 인물은 이 명단의 역할과 캐릭터 설정에 맞게 그리고, 명단에 없는 사실을 지어내 단정하지 않는다.`,
    ...cast.map((m) => rosterLine(m, fill)),
  ].join("\n");
}

/** 불러온 카드 본문 ('# 이번 장면 인물'). 넣을 카드가 없으면 빈 문자열 */
export function castCardsSection(cards: readonly CastMember[], fill: (t: string) => string) {
  const blocks = cards.flatMap((member) => {
    const fields = [
      ["인물 설정", member.profile],
      ["말투·대표 대사", member.speech],
      ["관계와 호칭", member.relations],
    ].flatMap(([label, value]) => (value.trim() ? [`[${label}]\n${fill(value.trim())}`] : []));
    return fields.length ? [`## ${member.name.trim()}\n${fields.join("\n")}`] : [];
  });
  if (!blocks.length) return "";
  return `# 이번 장면 인물 (등장인물 목록 중 지금 장면에 있거나 방금 언급된 인물의 설정)\n${blocks.join("\n\n")}`;
}

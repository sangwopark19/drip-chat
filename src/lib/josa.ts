/*
 * 이름 뒤 조사를 받침에 맞춘다 (서버·클라이언트 공용).
 *   withJosa("민준", "가") → "민준이", withJosa("지우", "을") → "지우를", withJosa("하늘", "으로") → "하늘로"
 * 조사는 어느 쪽 모양으로 넘겨도 된다. 설정 문구의 {{user}}가 같은 자리는 fillPlaceholders(lib/chat-format.ts)가 고친다.
 */

/** 끝소리: 받침 없음 · ㄹ 받침 · 그 밖의 받침 */
type FinalSound = "none" | "rieul" | "other";

type Particle = {
  /** [받침 있을 때, 받침 없을 때, 받침을 알 수 없을 때] */
  forms: readonly [string, string, string];
  /** ㄹ 받침 뒤에서도 받침 없을 때 모양을 쓴다 (하늘로) */
  rieulAsNone?: boolean;
  /** 문장 속에서 조사로 볼 조건(정규식 전방 탐색). 낱말 첫머리와 헷갈리기 쉬운 조사만 정한다. */
  ahead?: string;
};

/** 뒤에 한글이 이어지지 않는다 (지우다운·민준아저씨처럼 조사가 아닌 낱말을 거른다) */
const END = "(?![가-힣])";
const endOr = (next: string) => `(?:(?=[${next}])|${END})`;

/** 부르는 말 (민준아, 지우야) */
const VOCATIVE: Particle = { forms: ["아", "야", "아(야)"], ahead: END };

const PARTICLES: Particle[] = [
  { forms: ["이", "가", "(이)가"], ahead: END },
  { forms: ["은", "는", "은(는)"] },
  { forms: ["을", "를", "을(를)"] },
  { forms: ["과", "와", "와(과)"] },
  { forms: ["으로", "로", "(으)로"], rieulAsNone: true },
  { forms: ["이랑", "랑", "(이)랑"] },
  VOCATIVE,
  // '야'만 쓰면 서술(민준이야)로 본다. 문장 속에서는 뒤에 오는 글자로 부르는 말인지 가린다(fixJosaAfter).
  { forms: ["이야", "야", "(이)야"] },
  { forms: ["이여", "여", "(이)여"], ahead: END },
  { forms: ["이나", "나", "(이)나"], ahead: endOr("마") },
  { forms: ["이든", "든", "(이)든"], ahead: endOr("지가") },
  { forms: ["이며", "며", "(이)며"], ahead: END },
  { forms: ["이라", "라", "(이)라"], ahead: "(?=[고는면서도니며던기])" },
  { forms: ["이란", "란", "(이)란"], ahead: END },
  { forms: ["이다", "다", "(이)다"], ahead: END },
  // 받침 없는 말 뒤에서도 줄이지 않은 모양(지우이었다)이 맞춤법에 맞아, 받침을 모르면 그대로 쓴다.
  { forms: ["이었", "였", "이었"] },
  { forms: ["이에요", "예요", "이에요"] },
  { forms: ["이어서", "여서", "이어서"] },
  { forms: ["이어도", "여도", "이어도"] },
];

/** 쓰인 조사 표기 → 조사. "(이)가"·"이(가)"·"을/를" 같은 겸용 표기도 받는다. */
const SPELLINGS = new Map<string, Particle>();
for (const particle of PARTICLES) {
  const [a, b, both] = particle.forms;
  const dual = a.length === 1 && b.length === 1 ? [`${a}(${b})`, `${b}(${a})`, `(${a})${b}`, `${a}/${b}`, `${b}/${a}`] : [];
  for (const spelling of [a, b, both, ...dual]) SPELLINGS.set(spelling, particle);
}

/** 글 맨 앞의 조사 표기. 긴 표기부터 맞춰 본다 (이야 → 이). */
const LEADING = new RegExp(
  `^(?:${[...SPELLINGS]
    .sort(([a], [b]) => b.length - a.length)
    .map(([spelling, { ahead = "" }]) => spelling.replace(/[()]/g, "\\$&") + ahead)
    .join("|")})`,
);

/** '야' 뒤에 이것이 오면 부르는 말로 본다 (지우야, → 민준아,). 그 밖에는 서술이다 (지우야. → 민준이야.) */
const CALLING = /^(?:[,!~…]|[ \t]|\.\.)/;

/** 숫자 끝소리 (영·일·이·삼·사·오·육·칠·팔·구). 끝이 0이면 십·백·천·만으로 읽혀도 받침이 있다. */
const DIGIT_SOUNDS: FinalSound[] = ["other", "rieul", "none", "other", "none", "none", "other", "rieul", "rieul", "none"];

/**
 * 낱말의 끝소리. 한글은 마지막 음절로, 숫자는 한자어 읽기로, 영문은 흔한 이름 발음으로 어림한다.
 * 끝의 괄호 덧붙임·따옴표·기호·이모지는 건너뛴다 ("탐정 사무소 '자정'" → 정, "'서하(학생)'" → 하). 알 수 없으면 undefined
 */
function finalSound(word: string): FinalSound | undefined {
  // 따옴표로 감싼 이름도 괄호 덧붙임을 뺄 수 있게 닫는 괄호 바깥 기호부터 지운다.
  const text = word
    .replace(/[^\p{L}\p{N})]+$/u, "")
    .replace(/\s*\([^()]*\)$/, "")
    .replace(/[^\p{L}\p{N}]+$/u, "");
  const last = text.at(-1) ?? "";
  const syllable = last.charCodeAt(0) - 0xac00;
  if (syllable >= 0 && syllable <= 11171) {
    const final = syllable % 28;
    return final === 0 ? "none" : final === 8 ? "rieul" : "other";
  }
  if (/[0-9]/.test(last)) return DIGIT_SOUNDS[Number(last)];
  const latin = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]+$/)?.[0];
  return latin ? latinSound(latin) : undefined;
}

/** 영문 이름 끝소리. 한국어로 읽을 때 받침이 생기는지 본다 (Paul 폴, Tom 톰, Jack 잭 / Mike 마이크, Mark 마크, Alex 알렉스) */
function latinSound(word: string): FinalSound {
  const [last, prev = "", before = ""] = [...word].reverse();
  if (last === "l" || (last === "e" && prev === "l")) return "rieul"; // Paul 폴, Kyle 카일
  if (last === "m" || last === "n" || word.endsWith("ng")) return "other"; // Tom 톰, John 존, Kang 강
  if (last === "e") return /[mn]/.test(prev) && /[aeiouymn]/.test(before) ? "other" : "none"; // Jane 제인, Anne 앤 / Mike 마이크
  // 짧은 모음 뒤 b·c·k·p·t는 받침으로 읽는다 (Bob 밥, Eric 에릭, Jack 잭, Philip 필립, Matt 맷 / Mark 마크, Robert 로버트)
  if (/[bckpt]/.test(last)) return /[aeiouy]/.test(prev) || prev === last || (last === "k" && prev === "c") ? "other" : "none";
  return "none"; // Leo, Peter 피터, James 제임스, David 데이비드, Sarah 사라
}

function pick(word: string, { forms, rieulAsNone }: Particle) {
  const sound = finalSound(word);
  if (!sound) return forms[2];
  return sound === "none" || (sound === "rieul" && rieulAsNone) ? forms[1] : forms[0];
}

/**
 * word 뒤에 받침에 맞는 조사를 붙인다. 조사는 어느 쪽 모양으로 넘겨도 된다.
 *   withJosa("민준", "와") → "민준과", withJosa('"카일"', "를") → '"카일"을'
 * 받침을 알 수 없는 이름(한자·이모지 등)은 "(이)가"처럼 겸용 표기를 쓴다. 목록에 없는 조사는 그대로 붙인다.
 * '야'는 서술(민준이야)로 본다. 부르는 말은 '아'로 넘긴다.
 */
export function withJosa(word: string, particle: string) {
  const found = SPELLINGS.get(particle);
  return word + (found ? pick(word, found) : particle);
}

/**
 * rest 맨 앞에 붙은 조사를 word 받침에 맞춘다. word 바로 뒤에 이어지는 글을 넘긴다.
 *   fixJosaAfter("민준", "가 들어선다") → "이 들어선다", fixJosaAfter("지우", "(이)랑 함께") → "랑 함께"
 * 조사가 아니면 그대로 돌려준다 (지우의, 지우다운, 민준아저씨).
 */
export function fixJosaAfter(word: string, rest: string) {
  const josa = leadingJosa(rest);
  return josa ? pick(word, josa.particle) + josa.after : rest;
}

/** 글 맨 앞의 조사와 그 뒤의 글 */
function leadingJosa(rest: string) {
  const written = LEADING.exec(rest)?.[0];
  if (!written) return null;
  const after = rest.slice(written.length);
  return { particle: written === "야" && CALLING.test(after) ? VOCATIVE : SPELLINGS.get(written)!, after };
}

/** 받침과 무관한 조사와 '이다' 꼴. '씨' 뒤에 이것이 오면 높임말로 본다 (씨앗·씨름·씨익은 거른다) */
const PLAIN_JOSA = /^(?:의|에|께|한테|하고|도|만|까지|부터|보다|처럼|같|조차|마저|밖에|인|입)/;

/**
 * 이름 대신 부르는 말('당신') 뒤에서는 높임말(님·씨)과 부르는 말(아·야)을 떼고 조사를 맞춘다. rest는 fixJosaAfter와 같다.
 *   ("당신", " 씨는 웃는다") → "은 웃는다", ("당신", "야, 일어나") → ", 일어나", ("당신", "야말로") → "이야말로"
 */
export function fixReaderWordAfter(word: string, rest: string): string {
  // 님은 '당신'처럼 받침이 있어 뒤의 조사가 그대로 맞는다.
  const nim = /^\s*님/.exec(rest);
  if (nim) return rest.slice(nim[0].length);
  const ssi = /^[ \t]*씨/.exec(rest);
  if (ssi) {
    const after = rest.slice(ssi[0].length);
    if (!/^[가-힣]/.test(after) || LEADING.test(after) || PLAIN_JOSA.test(after)) {
      // 씨는 받침이 없어 닫는 따옴표 뒤의 조사까지 다시 맞춘다 ('당신'이라고).
      const quote = /^["'”’」』]*/.exec(after)![0];
      return quote + fixJosaAfter(word, after.slice(quote.length));
    }
  }
  const josa = leadingJosa(rest);
  return josa?.particle === VOCATIVE ? josa.after : fixJosaAfter(word, rest);
}

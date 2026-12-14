/**
 * 상태창에서 지원하는 작은 CSS 문법. 스타일시트를 만들지 않고 검증된 숫자와 정해진 단어만
 * Web Animations API에 넘긴다. 이름은 템플릿 안에서만 쓰고 상태 값·이름 자리는 해석하지 않는다.
 */
export const MOTION_LIMITS = { definitions: 8, frames: 8, elements: 12 } as const;
type Frame = { offset: number; opacity?: number; transform?: string };
type Timing = {
  duration: number;
  easing: string;
  iterations: number | "infinite";
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
};
export type StatusMotion = Timing & { frames: Frame[] };

const DECIMAL = /^-?(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})$/;
function transform(value: string) {
  if (value === "none") return value;
  const match = /^(translateX|translateY|rotate|scale)\(\s*([-\d.]+)(px|deg)?\s*\)$/.exec(value);
  if (!match || !DECIMAL.test(match[2])) return null;
  const [, fn, raw, unit] = match;
  const n = Number(raw);
  if (fn === "scale") return !unit && n >= 0.85 && n <= 1.15 ? `scale(${n})` : null;
  const rotate = fn === "rotate";
  const expected = rotate ? "deg" : "px";
  if ((unit !== expected && (unit || n !== 0)) || Math.abs(n) > (rotate ? 15 : 12)) return null;
  return `${fn}(${n}${expected})`;
}

function properties(raw: string) {
  const frame: Omit<Frame, "offset"> = {};
  for (const part of raw.split(";")) {
    if (!part.trim()) continue;
    const pair = part.split(":");
    if (pair.length !== 2) return null;
    const [key, value] = pair.map((v) => v.trim());
    if (key === "opacity" && DECIMAL.test(value) && +value >= 0 && +value <= 1) frame.opacity = +value;
    else if (key === "transform") {
      const safe = transform(value);
      if (!safe) return null;
      frame.transform = safe;
    } else return null;
  }
  return frame.opacity !== undefined || frame.transform ? frame : null;
}

/** 속성 없는 style 태그 안은 완결된 @keyframes 묶음만 허용한다. 한 부분이라도 다르면 통째로 버린다. */
export function readKeyframes(css: string): Map<string, Frame[]> | null {
  if (css.length > 4096) return null;
  let rest = css.trim();
  const result = new Map<string, Frame[]>();
  while (rest) {
    const head = /^@keyframes\s+([A-Za-z][\w-]{0,31})\s*\{/.exec(rest);
    if (!head || result.has(head[1]) || result.size >= MOTION_LIMITS.definitions) return null;
    rest = rest.slice(head[0].length).trimStart();
    const frames: Frame[] = [];
    while (!rest.startsWith("}")) {
      const step = /^([^{}]{1,64})\{([^{}]{1,180})\}/.exec(rest);
      if (!step) return null;
      const values = properties(step[2]);
      if (!values) return null;
      for (const at of step[1].split(",").map((s) => s.trim())) {
        if (frames.length >= MOTION_LIMITS.frames || !/^(?:from|to|\d{1,3}%)$/.test(at)) return null;
        const offset = at === "from" ? 0 : at === "to" ? 1 : parseInt(at, 10) / 100;
        frames.push({ offset, ...values });
      }
      rest = rest.slice(step[0].length).trimStart();
    }
    frames.sort((a, b) => a.offset - b.offset);
    if (frames[0]?.offset !== 0 || frames.at(-1)?.offset !== 1) return null;
    result.set(head[1], frames);
    rest = rest.slice(1).trimStart();
  }
  return result.size ? result : null;
}

/** 이름·재생 시간은 필수다. 지연, 다중 효과, 변수, 다른 문서의 애니메이션은 받지 않는다. */
export function resolveMotion(raw: string, definitions: Map<string, Frame[]>): StatusMotion | null {
  if (raw.length > 120) return null;
  const parts = raw.trim().split(/\s+/);
  let frames: Frame[] | undefined;
  const time: Partial<Timing> = {};
  for (const part of parts) {
    if (!time.duration && /^(?:\d{1,2}(?:\.\d{1,3})?s|\d{4,5}ms)$/.test(part)) {
      time.duration = parseFloat(part) * (part.endsWith("ms") ? 1 : 1000);
      if (time.duration < 1000 || time.duration > 30000) return null;
    } else if (!time.easing && /^(linear|ease|ease-in|ease-out|ease-in-out)$/.test(part)) time.easing = part;
    else if (!time.direction && /^(normal|reverse|alternate|alternate-reverse)$/.test(part)) time.direction = part as Timing["direction"];
    else if (!time.iterations && /^(infinite|[1-9]|10)$/.test(part)) time.iterations = part === "infinite" ? part : +part;
    else if (!frames && definitions.has(part)) frames = definitions.get(part);
    else return null;
  }
  if (!frames || !time.duration) return null;
  for (let i = 1; i < frames.length; i++) {
    // 입력은 정수 퍼센트다. 0.5초 경계에서 부동소수점 오차로 거절하지 않게 간격을 원래 단위로 읽는다.
    const percent = Math.round((frames[i].offset - frames[i - 1].offset) * 100);
    if (percent * time.duration < 500 * 100) return null;
  }
  return { easing: "ease", direction: "normal", iterations: 1, ...time, duration: time.duration, frames };
}

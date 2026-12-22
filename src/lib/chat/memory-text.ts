import { withoutStatusWindow } from "@/lib/status-window";

/*
 * 장기 기억 요약에 쓰는 순수 함수: 지시문, 글자 수 맞추기, 세부기억 검색어.
 * memory.ts(요약·저장)와 context.ts(검색)가 쓰고, 테스트에서 바로 불러온다.
 *
 * 2026-11-06 같은 대본 실측(100턴·심은 사실 10개, docs/research/research_notes/chattier-2026-11-06/05-아른-기억력-실측.md):
 * - 출력 상한이 1,200토큰이면 한국어 요약이 약 1,600자에서 잘렸다(DeepSeek V4 Flash, 글자당 약 0.75토큰).
 *   메모리북은 시간순이라 잘리는 쪽이 가장 최근 사건이고, 잘린 메모리북이 다음 갱신의 입력이 되어 초반 사실도 빠졌다.
 * - '3,000자 이내'로 지시해도 모델은 3,600~4,400자를 썼고, 다시 줄여 달라고 하면 같은 글을 그대로 돌려줬다(6번 중 4번).
 *   그래서 글자 수는 코드로 맞춘다: 메모리북은 '줄거리'의 오래된 항목부터 빼고(fitMemoryBook), 나머지는 줄 끝에서 자른다.
 * - 요약이 주어를 뒤바꿨다("한결이 유건을 곰돌이라 부름" → "유건이 한결을 곰돌이라 부름"). 주어를 쓰게 하고 고정 사실을 따로 둔다.
 * - 최근 메시지 4개를 이어 붙인 검색어는 긴 캐릭터 답변이 질문을 덮어 질문마다 같은 조각을 불러왔다.
 *   사용자 메시지만 쓰면 10문항 중 9개에서 맞는 조각을 찾았다(직전 답변 300자를 붙이면 6~7개).
 */

/** 요약 담당 모델의 기본 지시 */
export const MEMORY_SUMMARY_INSTRUCTIONS =
  "너는 롤플레이 대화의 기록 담당자다. 등장인물, 관계 변화, 약속, 중요한 사건과 설정을 사실대로 간결하게 한국어로 정리한다. " +
  "모든 문장에 주어를 쓰고(누가 누구에게 무엇을), 인물을 서로 바꿔 쓰지 않는다. 추측하거나 새로 지어내지 않는다.";

/** 이어쓰기(사용자 입력 없이 계속) 때 대화에 넣는 사용자 턴 */
export const CONTINUE_STORY_TURN = "(이야기를 계속 이어가 주세요)";

/** 요약 지시에 적는 목표 글자 수. 모델이 지시보다 20~30% 길게 써서 상한의 70%(100자 단위)로 요구한다. */
export function summaryTargetChars(maxChars: number) {
  return Math.max(100, Math.floor((maxChars * 0.7) / 100) * 100);
}

/**
 * 요약 출력 토큰 상한. 모델이 상한 글자 수를 넘겨 써도(실측 최대 약 1.8배) 끝까지 쓰게 글자당 1.5토큰 + 300을 준다
 * (DeepSeek V4 Flash 약 0.72, Claude 계열 약 1.05). 넘친 글자는 fit 함수가 맞춘다. 짧은 요약도 1,200토큰 아래로는 내리지 않는다.
 */
export function summaryMaxTokens(maxChars: number) {
  return Math.max(1200, Math.ceil(maxChars * 1.5) + 300);
}

/** 출력 상한에 걸려 끊긴 글에서 끝의 미완성 줄을 뺀다 (줄이 하나뿐이거나 앞부분이 너무 짧아지면 그대로 둔다). */
export function dropUnfinishedLine(text: string) {
  const t = text.trimEnd();
  const nl = t.lastIndexOf("\n");
  return nl >= t.length * 0.5 ? t.slice(0, nl).trimEnd() : t;
}

/**
 * 글자 수 상한을 넘으면 줄 끝에서 자른다. 줄 끝이 앞쪽 절반 안에만 있으면 문장 끝, 그것도 없으면 글자 수로 자른다.
 * 줄이나 문장 중간에서 끊긴 항목이 남아 틀린 사실처럼 읽히지 않게 한다.
 */
export function clipToChars(text: string, maxChars: number) {
  const t = text.trim();
  if (t.length <= maxChars) return t;
  const head = t.slice(0, maxChars);
  const nl = head.lastIndexOf("\n");
  if (nl >= maxChars * 0.5) return head.slice(0, nl).trimEnd();
  let sentenceEnd = -1;
  for (const m of head.matchAll(/[.!?…。](?=\s|$)/g)) sentenceEnd = m.index + 1;
  if (sentenceEnd >= maxChars * 0.5) return head.slice(0, sentenceEnd).trimEnd();
  return head.trimEnd();
}

const PLOT_HEADING = /^(#{1,6}\s*|\*\*\s*)?줄거리/;
const AGREEMENTS_HEADING = /^(#{1,6}\s*|\*\*\s*)?합의와 제약/;
const ANY_HEADING = /^(#{1,6}\s|\*\*[^*]+\*\*\s*$)/;

/** 모델이 부분 순서를 바꿔 써도, 마지막 길이 축소에서 합의와 제약을 먼저 남긴다. */
function prioritizeAgreements(text: string) {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => AGREEMENTS_HEADING.test(line.trim()));
  if (at <= 0) return text;
  let end = lines.findIndex((line, i) => i > at && ANY_HEADING.test(line.trim()));
  if (end < 0) end = lines.length;
  return [...lines.slice(at, end), "", ...lines.slice(0, at), ...lines.slice(end)].join("\n").trim();
}

/**
 * 메모리북을 글자 수 상한에 맞춘다. 넘치면 '줄거리' 부분의 앞쪽(오래된) 줄부터 뺀다.
 * 그래도 넘치면 합의한 순서·조건을 먼저 남기고 나머지를 줄 끝에서 자른다.
 * 합의 부분 자체가 상한보다 길면 그 부분도 clipToChars의 제한을 받는다.
 */
export function fitMemoryBook(text: string, maxChars: number) {
  const t = text.trim();
  if (t.length <= maxChars) return t;
  const lines = t.split("\n");
  const plotAt = lines.findIndex((l) => PLOT_HEADING.test(l.trim()));
  if (plotAt < 0) return clipToChars(prioritizeAgreements(t), maxChars);
  let plotEnd = lines.findIndex((l, i) => i > plotAt && ANY_HEADING.test(l.trim()));
  if (plotEnd < 0) plotEnd = lines.length;
  const head = lines.slice(0, plotAt + 1);
  const plot = lines.slice(plotAt + 1, plotEnd);
  const tail = lines.slice(plotEnd);
  const joined = () => [...head, ...plot, ...tail].join("\n").trim();
  while (plot.length && joined().length > maxChars) plot.shift();
  while (plot.length && !plot[0].trim()) plot.shift();
  return clipToChars(prioritizeAgreements(joined()), maxChars);
}

/** 메모리북 갱신 지시: 합의한 순서·조건을 일회성 줄거리와 분리해 보존한다. */
export function memoryBookInstruction(previous: string, maxChars: number) {
  return [
    `아래 [기존 메모리북]과 [새 대화]를 합쳐 ${summaryTargetChars(maxChars).toLocaleString()}자 안팎(최대 ${maxChars.toLocaleString()}자)의 메모리북으로 다시 정리하라.`,
    "- '## 합의와 제약', '## 고정 사실', '## 줄거리' 순서로 세 부분을 쓴다. 항목마다 '- '로 시작하는 짧은 문장을 쓴다.",
    "- 합의와 제약을 최우선으로 보존한다: 사용자가 정했거나 서로 합의한 작업 순서·계획·역할 분담, 약속, 허용·금지·보류 조건을 쓴다. 순서는 모든 단계와 선후 관계를 한 줄에 남기고, 조건·시점·누가 무엇을 할지도 유지한다. 기존 메모리북의 줄거리에만 있던 합의도 이 부분으로 옮긴다.",
    "- 후속 작업 묘사·다른 업무 분담·시간 경과만으로 앞선 순서나 조건이 취소·대체됐다고 추측하지 않는다. 명시적으로 바꾸거나 취소한 말이 있을 때만 해당 합의를 갱신한다. 완료·취소가 확인되면 상태를 표시하되 어떤 순서와 약속이었는지 짧은 이력을 남긴다. 오래됐거나 최근 대화에서 반복되지 않았다는 이유로 빼지 않는다.",
    "- 자료의 사용자/캐릭터 발화자 구분을 따른다. 사용자 지정·정정은 캐릭터의 추측이나 임의 설정으로 덮어쓰지 않는다. 캐릭터가 제안했지만 사용자가 수락하지 않은 계획은 합의로 만들지 않는다. 근거 없는 캐릭터 설명을 확정된 고정 사실로 승격하지 않는다.",
    "- 고정 사실(전체의 절반 이내, 인물마다 8줄 이내): 쉽게 바뀌지 않는 상태만 쓴다. 이름·나이·직업·가족, 생일, 알레르기·건강, 애칭·호칭(누가 누구를 어떻게 부르는지), 주고받은 선물, 아직 지킬 약속, 비밀, 자주 가는 장소. 비슷한 사실은 한 줄로 합친다. 새 대화에서 바뀌거나 취소되지 않았으면 지우지 않는다.",
    "- 줄거리: 있었던 일(누가 무엇을 했는지)을 시간순으로 쓴다. 사건은 고정 사실에 쓰지 않는다. 합의와 제약은 줄거리에만 남기지 않는다. 길이가 넘치면 반복된 설명과 오래된 사소한 사건부터 줄인다.",
    "- 모든 문장에 주어를 쓴다(누가 누구에게 무엇을). 인물을 서로 바꿔 쓰지 않는다.",
    `[기존 메모리북]\n${previous.trim() || "(없음)"}`,
  ].join("\n");
}

/** 사용자 메시지가 이보다 짧으면("응", "그래서?") 검색어에 지금 장면을 덧붙인다 */
const SHORT_USER_MESSAGE = 15;
const USER_QUERY_CHARS = 1000;
const SCENE_QUERY_CHARS = 300;

/**
 * 세부기억 검색어. 마지막 사용자 메시지를 쓴다(긴 캐릭터 답변이 질문을 덮지 않게).
 * 사용자 메시지가 아주 짧거나 이어쓰기라 없으면 마지막 캐릭터 답변의 끝부분(지금 장면)을 쓴다.
 */
export function memoryQuery(turns: { role: string; content: string }[], statusWindow = false) {
  const user = turns
    .findLast((t) => t.role === "user" && t.content.trim() && t.content.trim() !== CONTINUE_STORY_TURN)
    ?.content.trim()
    .slice(0, USER_QUERY_CHARS);
  // 상태창을 켠 작품이면 답변 끝의 고정 상태창 태그(<hud …/>)는 장면이 아니라서 빼고 자른다.
  const reply = turns.findLast((t) => t.role === "assistant")?.content;
  const scene = reply === undefined ? undefined : withoutStatusWindow(reply, statusWindow).trim().slice(-SCENE_QUERY_CHARS);
  const lastIsContinue = turns.at(-1)?.content.trim() === CONTINUE_STORY_TURN;
  if (user && !lastIsContinue && user.length >= SHORT_USER_MESSAGE) return user;
  return [lastIsContinue ? "" : user, scene].filter(Boolean).join("\n");
}

export function keywordScore(query: string, text: string) {
  const words = new Set(query.toLowerCase().split(/[\s.,!?'"“”‘’*()~]+/).filter((w) => w.length >= 2));
  if (!words.size) return 0;
  const hay = text.toLowerCase();
  let hits = 0;
  for (const w of words) if (hay.includes(w)) hits++;
  return hits / words.size;
}

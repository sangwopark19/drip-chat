import "server-only";

import { readAffinity } from "@/components/character-editor/simple-draft";
import type { CharacterChatSettings, StatusWindowConfig } from "@/db/schema";
import { readerStatusWindow } from "@/lib/chat/reader-status-window";
import { GAME_RESULT_RULE, gameStatusWindow } from "@/lib/game";
import {
  currentStatusWindow, initialStatusWindow, readStatusWindow, statusWindowRule,
  statusWindowTag, stripStatusWindow, type StatusWindowDisplay, type StatusWindowValues,
} from "@/lib/status-window";
import { gameFrom } from "@/lib/validation/game";
import { statusWindowFrom } from "@/lib/validation/status-window";
import { classify } from "./safety";

export type MobileStatus = { display: StatusWindowDisplay; values: StatusWindowValues };

// 웹에서 작성한 값은 본문 승인 범위 밖이다. 임의 글, HTML, 단축어는 앱 화면으로 보내지 않는다.
const moods = new Set([
  "평온", "안정", "안도", "편안", "편안함", "반가움", "신뢰", "친근함", "흐뭇함", "즐거움", "기쁨", "행복", "기대",
  "호기심", "설렘", "호감", "그리움", "부끄러움", "수줍음", "당황", "긴장", "놀람", "혼란", "걱정", "불안", "의심",
  "경계", "두려움", "서운함", "슬픔", "실망", "외로움", "분노", "짜증", "피곤함", "무심함", "차분함", "진지함",
]);

/** 승인 시점의 게임 또는 간편 호감도만 사용한다. 수치 상한과 노출할 필드는 웹 저장 때와 같은 방식으로 만든다. */
export function mobileStatusConfig(settings: CharacterChatSettings | undefined): StatusWindowConfig | undefined {
  if (settings?.game) {
    const game = gameFrom(settings.game);
    if (!game) return;
    const config = gameStatusWindow(game);
    if (config.fields.every(field => classify(field.label) === "allow")) return config;
    return;
  }
  const statusWindow = statusWindowFrom(settings?.statusWindow);
  if (statusWindow?.enabled && readAffinity({ statusWindow })?.enabled) return statusWindow;
}

/** 앱은 웹의 자유 형식 상태 값 중 감정 낱말과 호감도만 허용한다. 미완성 태그는 저장하지 않는다. */
function readValues(display: StatusWindowDisplay, text: string) {
  if (display.gameLimits) return readStatusWindow(text, display);
  const tags = stripStatusWindow(text, { completeOnly: true }).tags;
  const raw = readStatusWindow(tags.join("\n"), display);
  const values: StatusWindowValues = {};
  if (raw?.affinity && /^(?:0|[1-9]\d?|100)$/.test(raw.affinity)) values.affinity = raw.affinity;
  if (raw?.mood && moods.has(raw.mood)) values.mood = raw.mood;
  return values;
}

export function mobileStatus(
  settings: CharacterChatSettings | undefined,
  approved: { role: string; text: string; id: string }[],
  regenerateId?: string,
): MobileStatus | undefined {
  const display = readerStatusWindow(mobileStatusConfig(settings));
  if (!display) return;
  const replies = approved.filter(m => m.role === "assistant" && m.id !== regenerateId).map(m => m.text);
  if (display.gameLimits) return { display, values: currentStatusWindow(display, replies) };

  // 감정 값이 허용되지 않은 답변은 건너뛰고 그 직전의 안전한 값부터 이어 간다.
  const values = initialStatusWindow(display);
  const found = new Set<string>();
  for (let i = replies.length - 1; i >= 0 && found.size < display.fields.length; i--) {
    for (const [key, value] of Object.entries(readValues(display, replies[i]) ?? {})) {
      if (found.has(key)) continue;
      values[key] = value;
      found.add(key);
    }
  }
  return { display, values };
}

export function mobileStatusRule(config: StatusWindowConfig, fill: (text: string) => string) {
  return [
    config.gameLimits ? GAME_RESULT_RULE : "감정과 호감도는 이번에 일어난 일만 반영한다.",
    statusWindowRule(config, fill),
    config.gameLimits ? "" : "감정에는 다음 중 한 단어만 쓴다. " + [...moods].join(", "),
  ].filter(Boolean).join("\n");
}

/**
 * 상태창을 쓰는 작품에서만 마지막 태그를 모아 검증한다. 스트림 중간에서 잘린 태그도 본문에 섞지 않는다.
 * 태그 외의 출력은 모두 기존 누적 등급 검사에 넘기고, 원본 속성은 저장하거나 다음 프롬프트에 복사하지 않는다.
 */
export async function* splitMobileStatus(
  source: AsyncIterable<string>,
  display: StatusWindowDisplay,
  update: (values: StatusWindowValues) => void,
) {
  let pending = "";
  for await (const part of source) {
    pending += part;
    // '<' 또는 '<h'에서 끊기는 경우를 포함해 상태창 시작 부분에서만 보류한다.
    const start = pending.search(/<(?:(?:h|hu)?$|hud(?=[\s/>]|$))/i);
    if (start < 0) {
      yield pending;
      pending = "";
      continue;
    }
    if (start) yield pending.slice(0, start);
    pending = pending.slice(start);
    if (pending.length > 2048) throw Error("policy");
  }
  if (!pending) return;
  const tag = pending.trimEnd();
  const { tags, attrs } = stripStatusWindow(tag, { completeOnly: true });
  if (tags.length !== 1 || tags[0] !== tag) {
    // 출력 상한에 걸려 닫히지 않은 상태창만 버린다. 뒤에 본문이 더 있다면 태그로 가릴 수 없다.
    if (/^<hud(?:[ \t][^<>\r\n]*)?$/i.test(tag) && classify(tag.slice(4)) === "allow") return;
    yield pending;
    return;
  }
  if (classify(attrs.flat().join(" ")) !== "allow") throw Error("policy");
  const values = readValues(display, tag);
  if (values) update(values);
}

export function appendMobileStatus(text: string, status?: MobileStatus, changes?: StatusWindowValues) {
  if (!status || !changes || !Object.keys(changes).length) return text;
  return text.trimEnd() + "\n" + statusWindowTag(status.display, { ...status.values, ...changes });
}

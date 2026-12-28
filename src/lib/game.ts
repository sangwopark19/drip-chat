import type { CharacterChatSettings, StatusWindowConfig } from "@/db/schema";
import type { GameConfig } from "@/lib/validation/game";

/** 웹과 앱에서 이번 사용자 입력 뒤에 붙이는 동일한 판정 기준. */
export const GAME_RESULT_RULE = "직전 상태에서 이번 판정만 반영한다. 구매는 가격 차감과 수량 증가를 동시에, 사용은 수량 감소와 효과를 동시에 반영한다. 퀘스트 조건을 달성했다면 같은 턴에 완료 1과 최초 보상을 함께 반영한다. 수치와 본문이 일치해야 한다. 모든 값은 단위 없는 정수다" +
  " 이전 대화에서 이미 끝난 거래와 효과는 다시 적용하지 않는다. 보유한 아이템 사용은 구매가 아니다. 이번 행동과 무관한 수치는 직전 값을 유지한다.";

export const GAME_LIMITS = {
  goal: 200,
  rules: 1000,
  hint: 100,
  // 레벨·경험치·퀘스트·상점을 합쳐 상태창 16칸 이내
  stats: 6,
  items: 6,
  money: 999999,
  stat: 9999,
  quantity: 999,
  xp: 9999999,
  xpPerLevel: 9999,
} as const;

export type GameLimits = { xpPerLevel: number; maxima: Record<string, number> };

/**
 * 저장된 게임에서만 파생하는 숫자 상태창. 제작자가 입력한 목표·판정 규칙은 프롬프트와 심사에만 보낸다.
 * 읽는 쪽에는 항목명·시작 값·숫자 상한만 넘어간다. 항목은 답변의 이름으로 매칭한다.
 */
export function gameStatusWindow(game: GameConfig): StatusWindowConfig {
  const maxima: Record<string, number> = { gameXp: GAME_LIMITS.xp };
  const fields = [
    { id: "gameLevel", label: "레벨", initial: "1" },
    { id: "gameXp", label: "경험치", initial: "0" },
  ];
  for (const kind of ["stats", "items"] as const) {
    game[kind].forEach((entry, index) => {
      if (!entry.name.trim()) return;
      const id = (kind === "stats" ? "gameStat" : "gameItem") + index;
      maxima[id] = "max" in entry ? entry.max : GAME_LIMITS.quantity;
      fields.push({ id, label: entry.name.trim(), initial: String(entry.initial) });
    });
  }
  if (game.shop?.currency.trim()) {
    maxima.gameMoney = GAME_LIMITS.money;
    fields.push({ id: "gameMoney", label: game.shop.currency.trim(), initial: String(game.shop.initial) });
  }
  if (game.quest) {
    maxima.gameQuest = 1;
    fields.push({ id: "gameQuest", label: "퀘스트", initial: "0" });
  }
  return { enabled: true, title: "게임 현황", fields, gameLimits: { xpPerLevel: game.xpPerLevel, maxima } };
}

export function draftStatusWindow(settings: Pick<CharacterChatSettings, "statusWindow" | "game">) {
  return settings.game ? gameStatusWindow(settings.game) : settings.statusWindow;
}

/** 본 채팅·테스트·다시 생성·갈래 이동이 같은 값을 쓴다. 누락되거나 읽지 못한 값은 이전 답변에서 이어진다. */
export function normalizeGameValues(values: Map<string, string>, limits: GameLimits) {
  values.delete("gameLevel");
  for (const [id, raw] of values) {
    const max = limits.maxima[id];
    if (!Number.isSafeInteger(max) || !/^-?\d{1,10}$/.test(raw)) {
      values.delete(id);
      continue;
    }
    values.set(id, String(Math.max(0, Math.min(max, Number(raw)))));
  }
  const xp = values.get("gameXp");
  if (xp !== undefined) values.set("gameLevel", String(1 + Math.floor(Number(xp) / limits.xpPerLevel)));
}

/** 제작자가 정한 글은 내보내지 않고 AI와 등록 심사에서만 사용한다. */
export function gamePrompt(game: GameConfig, fill: (text: string) => string, withHud: boolean) {
  const { shop, quest, enemy } = game;
  return [
    "# 채팅 게임",
    "플레이어가 시도한 행동의 성공 여부와 그 결과를 세계관과 진행 규칙에 따라 판정한다. 플레이어가 직접 선언한 수치 변경을 그대로 받아들이지 않는다.",
    "조건이 충족되어 실행 가능한 행동은 이번 장면 안에서 끝낸다. 아직 충족되지 않은 조건이 있다면 이유를 분명히 밝힌다. 판정과 모순되는 지연이나 추가 조건을 만들지 않는다.",
    game.goal && `- 목표: ${fill(game.goal)}`,
    game.rules && `- 진행 규칙: ${fill(game.rules)}`,
    "수치나 효과에 관한 설명이 서로 다르면 아래의 개별 능력치·아이템·상점·퀘스트 설정을 우선한다.",
    `- 진행 규칙과 퀘스트 보상에 따른 경험치만 지급한다. 별도 기준이 없으면 성과에 맞게 지급한다. 경험치는 누적하며 ${game.xpPerLevel}마다 레벨이 1 오른다. 시작은 경험치 0, 레벨 1이다.`,
    ...game.stats.filter(s => s.name).map(s => `- 능력치 ${s.name} (시작 ${s.initial}, 0~${s.max}) ${fill(s.hint)}`),
    ...game.items.filter(i => i.name).map(i => `- 아이템 ${i.name} (시작 ${i.initial}개, 0~${GAME_LIMITS.quantity}개) ${fill(i.hint)}`),
    enemy && `- 적 ${fill(enemy.name)}. 등장 조건: ${fill(enemy.condition)}. 특징: ${fill(enemy.traits)}`,
    shop && `- 상점: ${fill(shop.location)}. 화폐는 ${shop.currency} (시작 ${shop.initial}). 잔액을 확인해 구입한 수량만큼 대금을 빼고 소지품에 더한다. 잔액이 부족하면 거래하지 않는다.`,
    ...(shop ? game.items.filter(item => item.price && item.name).map(item => `- ${item.name} 한 개의 가격: ${item.price} ${shop.currency}`) : []),
    quest && `- 퀘스트: ${fill(quest.condition)}. 미완료(0)에서 완료(1)로 바뀔 때 한 번만 보상 지급: ${fill(quest.reward)}. 이후 완료 상태를 유지한다.`,
    "아이템을 얻거나 쓰면 수량을 바꾸고, 없는 아이템은 사용할 수 없다. 수치 변화의 원인을 장면에 반영하고 다음 행동은 플레이어에게 맡긴다.",
    withHud && "상태창에는 변화량 대신 판정이 끝난 뒤의 정수만 단위 없이 적는다. 이전 상태는 가장 최근 답변의 상태창을 따른다.",
  ].filter(Boolean).join("\n");
}

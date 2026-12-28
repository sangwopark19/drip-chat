import { z } from "zod";
import { GAME_LIMITS as L } from "@/lib/game";
import { STATUS_WINDOW_LIMITS, statusWindowKeyId } from "@/lib/status-window";

const name = z.string().trim().max(STATUS_WINDOW_LIMITS.label, "게임 항목 이름은 12자까지 입력할 수 있어요")
  .refine(s => !s || (/^[\p{L}\p{M}\p{N} _-]+$/u.test(s) && !!statusWindowKeyId(s)), "게임 항목 이름에는 문자와 숫자, 띄어쓰기, 밑줄, 붙임표를 쓸 수 있어요");
const hint = z.string().trim().max(L.hint, `항목별 규칙은 ${L.hint}자까지 입력할 수 있어요`);
const amount = (label: string, min: number, max: number) =>
  z.number().int(`${label}에 정수를 입력해 주세요`).min(min, `${label}에 ${min} 이상을 입력해 주세요`).max(max, `${label}에 ${max} 이하를 입력해 주세요`);

export const gameSchema = z.object({
  goal: z.string().trim().max(L.goal, `게임 목표는 ${L.goal}자까지 입력할 수 있어요`),
  rules: z.string().trim().max(L.rules, `진행 규칙은 ${L.rules}자까지 입력할 수 있어요`),
  xpPerLevel: amount("레벨당 경험치", 1, L.xpPerLevel),
  stats: z.array(z.object({
    name, initial: amount("능력치 시작 값", 0, L.stat), max: amount("능력치 최댓값", 1, L.stat), hint,
  })).max(L.stats, `능력치는 ${L.stats}개까지 만들 수 있어요`),
  items: z.array(z.object({
    name, initial: amount("아이템 수량", 0, L.quantity), hint, price: amount("판매 가격", 0, L.money).optional(),
  })).max(L.items, `아이템은 ${L.items}개까지 만들 수 있어요`),
  enemy: z.object({ name: z.string().trim().max(30), condition: hint, traits: hint }).optional(),
  shop: z.object({ currency: name, initial: amount("시작 금액", 0, L.money), location: hint }).optional(),
  quest: z.object({ condition: hint, reward: hint }).optional(),
}).superRefine((game, ctx) => {
  const names = new Set(["레벨", "경험치", "퀘스트"]);
  if (game.shop?.currency) {
    const currency = statusWindowKeyId(game.shop.currency);
    if (names.has(currency)) ctx.addIssue({ code: "custom", path: ["shop", "currency"], message: "화폐 이름이 게임 항목과 겹쳐요" });
    names.add(currency);
  }
  for (const kind of ["stats", "items"] as const) {
    game[kind].forEach((entry, index) => {
      if ("max" in entry && entry.initial > entry.max) {
        ctx.addIssue({ code: "custom", path: [kind, index, "initial"], message: "능력치 시작 값은 최댓값을 넘을 수 없어요" });
      }
      const key = statusWindowKeyId(entry.name);
      if (!key) return; // 입력 중인 줄은 임시 저장 허용
      if (names.has(key)) ctx.addIssue({ code: "custom", path: [kind, index, "name"], message: `게임 항목 이름이 겹쳐요. ‘${entry.name}’을 바꿔 주세요` });
      names.add(key);
    });
  }
});

export type GameConfig = z.infer<typeof gameSchema>;

export function gameRequirements(game: GameConfig) {
  const messages: string[] = [];
  if (game.stats.some(s => !s.name.trim())) messages.push("능력치 이름을 입력해 주세요");
  if (game.items.some(i => !i.name.trim())) messages.push("아이템 이름을 입력해 주세요");
  if (game.enemy && !game.enemy.name.trim()) messages.push("적의 이름을 입력해 주세요");
  if (game.shop && !game.shop.currency.trim()) messages.push("화폐 이름을 입력해 주세요");
  if (game.shop && !game.items.some(i => i.price && i.price > 0)) messages.push("상점에서 판매할 아이템의 가격을 한 개 이상 정해 주세요");
  if (game.quest && (!game.quest.condition.trim() || !game.quest.reward.trim())) messages.push("퀘스트의 완료 조건과 보상을 입력해 주세요");
  return messages;
}

export function emptyGame(): GameConfig {
  return {
    goal: "",
    rules: "",
    xpPerLevel: 100,
    stats: [{ name: "체력", initial: 100, max: 100, hint: "위험한 행동에 실패하면 감소" }],
    items: [{ name: "회복약", initial: 1, hint: "사용하면 하나를 소모해 체력을 30 회복" }],
  };
}

export function gameFrom(input: unknown): GameConfig | undefined {
  if (!input) return;
  const parsed = gameSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

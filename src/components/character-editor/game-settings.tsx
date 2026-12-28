"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, Gamepad2, Plus, ScrollText, Store, Swords, Trash2 } from "lucide-react";
import { StatusWindowPanel } from "@/components/chat/status-window-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GAME_LIMITS as L, gameStatusWindow } from "@/lib/game";
import { initialStatusWindow, statusWindowDisplay, statusWindowKeyId } from "@/lib/status-window";
import { gameRequirements, gameSchema, type GameConfig } from "@/lib/validation/game";
import { ConfirmDialog } from "./confirm-dialog";
import { BoxedTextarea, Field, InputBox } from "./field";
import type { TabProps } from "./types";

const RULES = {
  "전투 규칙": "전투에서 먼저 적의 의도를 보여 준다. 공격과 회피의 결과는 능력치와 행동으로 판정하고 승리하면 경험치 25를 지급한다.",
  "생존 규칙": "한 행동마다 한 시간이 흐른다. 위험한 장소에서는 소지품을 활용할 기회를 주고, 충분히 쉬면 소모한 능력치를 회복한다.",
};
const STATS = [
  { name: "체력", initial: 100, max: 100, hint: "피해를 입으면 감소하고 쉬면 회복" },
  { name: "마력", initial: 50, max: 50, hint: "마법을 쓸 때마다 10 소모" },
  { name: "공격력", initial: 10, max: 100, hint: "무기 강화에 성공하면 5 증가" },
  { name: "방어력", initial: 5, max: 100, hint: "피해를 받을 때 이 수치만큼 경감" },
  { name: "포만감", initial: 80, max: 100, hint: "한 시간마다 5 감소하고 식사하면 30 회복" },
];

function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-muted-foreground">
    {text}{children}
  </label>;
}

function TextField({ label, value, onChange, max = L.hint, placeholder }: {
  label: string; value: string; onChange: (text: string) => void; max?: number; placeholder?: string;
}) {
  return <Label text={label}>
    <Input value={value} onChange={e => onChange(e.target.value)} className="h-10 bg-card text-foreground" maxLength={max} placeholder={placeholder} />
  </Label>;
}

function NumberField({ label, value, onChange, min = 0, max }: {
  label: string; value: number; onChange: (n: number) => void; min?: number; max: number;
}) {
  return <Label text={label}>
    <Input type="number" inputMode="numeric" min={min} max={max} step={1} value={value}
      onChange={e => onChange(Number(e.target.value))}
      aria-invalid={!Number.isInteger(value) || value < min || value > max}
      className="h-10 bg-card px-2 text-foreground tabular-nums [&::-webkit-inner-spin-button]:appearance-none" />
  </Label>;
}

function Remove({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button type="button" variant="ghost" size="icon" aria-label={name + " 삭제"} onClick={() => setOpen(true)}
      className="size-10 shrink-0 text-muted-foreground hover:text-destructive">
      <Trash2 />
    </Button>
    <ConfirmDialog open={open} onOpenChange={setOpen} title={`‘${name}’ 설정을 삭제할까요?`} confirmLabel="삭제" destructive onConfirm={onRemove} />
  </>;
}

function Setting({ label, icon, children, onRemove }: { label: string; icon: ReactNode; children: ReactNode; onRemove: () => void }) {
  return <section className="space-y-3 rounded-xl border bg-muted/25 p-3">
    <div className="flex items-center justify-between">
      <h4 className="flex items-center gap-2 text-sm font-semibold">{icon}{label}</h4>
      <Remove name={label} onRemove={onRemove} />
    </div>
    {children}
  </section>;
}

export function GameSettings({ draft, update, problems, compact }: TabProps & {
  compact?: { expanded: boolean; onChange: (expanded: boolean) => void };
}) {
  const game = draft.chatSettings.game;
  if (!game) return null;
  const { stats, items, enemy, shop, quest } = game;
  const patch = (changes: Partial<GameConfig>) => update(d => {
    if (!d.chatSettings.game) return {};
    return { chatSettings: { ...d.chatSettings, game: { ...d.chatSettings.game, ...changes } } };
  });
  const stat = (i: number, changes: Partial<GameConfig["stats"][number]>) =>
    patch({ stats: stats.map((s, j) => i === j ? { ...s, ...changes } : s) });
  const item = (i: number, changes: Partial<GameConfig["items"][number]>) =>
    patch({ items: items.map((s, j) => i === j ? { ...s, ...changes } : s) });
  const names = new Set([...stats, ...items].map(s => statusWindowKeyId(s.name)));
  if (shop) names.add(statusWindowKeyId(shop.currency));
  const invalid = gameSchema.safeParse(game).error?.issues[0]?.message;
  const messages = invalid ? [invalid] : problems.some(p => p.field === "game") ? gameRequirements(game) : [];
  const hud = invalid ? null : statusWindowDisplay(gameStatusWindow(game));
  const showSettings = !compact || compact.expanded || messages.length > 0;

  return (
    <section id="game-settings" aria-labelledby="game-heading" tabIndex={-1} className="min-w-0 scroll-mt-32 space-y-5 rounded-2xl border bg-card/60 p-4 sm:p-5">
      <div>
        <h2 id="game-heading" className="flex items-center gap-2 text-[17px] font-bold"><Gamepad2 className="size-5 text-primary" />게임 설정</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          AI가 행동의 결과를 판정해요. 게임 현황에는 항목 이름과 수치만 보여요. 규칙 원문은 독자에게 공개되지 않아요.
        </p>
      </div>
      {messages.length > 0 && <p role="alert" className="text-sm text-destructive">{messages.join(" · ")}</p>}
      <Field label="게임 목표" htmlFor="game-goal">
        <InputBox count={game.goal.length} max={L.goal}>
          <BoxedTextarea id="game-goal" value={game.goal} maxLength={L.goal} className="min-h-16"
            onChange={e => patch({ goal: e.target.value })} placeholder="해가 뜨기 전에 사라진 기관사를 찾아 열차를 출발시킨다." />
        </InputBox>
      </Field>
      <Field label="진행 규칙" htmlFor="game-rules">
        <InputBox count={game.rules.length} max={L.rules}>
          <BoxedTextarea id="game-rules" value={game.rules} maxLength={L.rules}
            onChange={e => patch({ rules: e.target.value })} placeholder="성공과 실패를 가르는 조건, 경험치를 얻는 방법과 결말을 정해 주세요." />
        </InputBox>
        <div className="flex flex-wrap gap-2">
          {Object.entries(RULES).map(([label, text]) => {
            const rules = [game.rules.trimEnd(), text].filter(Boolean).join("\n");
            return <Button key={label} variant="outline" size="sm" type="button" disabled={game.rules.includes(text) || rules.length > L.rules}
              onClick={() => patch({ rules })}><Plus />{label}</Button>;
          })}
        </div>
      </Field>
      {compact && !messages.length && (
        <button type="button" aria-expanded={showSettings} aria-controls="game-options" onClick={() => compact.onChange(!compact.expanded)}
          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left text-sm font-semibold">
          <span>능력치·아이템과 이벤트 설정
            <span className="mt-1 block text-xs font-normal text-muted-foreground">능력치 {stats.length}개 · 아이템 {items.length}개 · 경험치 {game.xpPerLevel}마다 레벨 상승</span>
          </span>
          <ChevronDown aria-hidden className={showSettings ? "size-4 shrink-0 rotate-180" : "size-4 shrink-0"} />
        </button>
      )}
      <div id="game-options" hidden={!showSettings} className="space-y-5">
        <div className="flex items-end gap-4">
          <div className="w-28 shrink-0">
            <NumberField label="레벨당 경험치" value={game.xpPerLevel} min={1} max={L.xpPerLevel} onChange={xpPerLevel => patch({ xpPerLevel })} />
          </div>
          <p className="pb-1 text-xs leading-relaxed text-muted-foreground">레벨 1에서 시작해요. 설정한 경험치를 모을 때마다 레벨이 올라요.</p>
        </div>
        <section id="game-stats" tabIndex={-1} className="scroll-mt-32 space-y-3 border-t pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold">능력치 <span className="ml-1 text-xs text-muted-foreground">{stats.length} / {L.stats}</span></h3>
            <Button variant="outline" size="sm" type="button" disabled={stats.length >= L.stats}
              onClick={() => patch({ stats: [...stats, { name: "", initial: 0, max: 100, hint: "" }] })}><Plus />능력치 추가</Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATS.map(s => <Button key={s.name} type="button" size="sm" variant="secondary"
              disabled={stats.length >= L.stats || names.has(statusWindowKeyId(s.name))}
              onClick={() => patch({ stats: [...stats, s] })}>{s.name}</Button>)}
          </div>
          {stats.map((s, i) => <fieldset key={i} className="min-w-0 space-y-2 rounded-xl bg-muted/60 p-3">
            <legend className="sr-only">{i + 1}번째 능력치</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_3.6rem_3.6rem_2.5rem] items-end gap-1 max-[370px]:grid-cols-2 sm:grid-cols-[minmax(0,1fr)_6rem_6rem_2.5rem] sm:gap-2">
              <TextField label="이름" value={s.name} max={12} onChange={name => stat(i, { name })} />
              <NumberField label="시작 값" value={s.initial} max={s.max} onChange={initial => stat(i, { initial })} />
              <NumberField label="최댓값" value={s.max} min={1} max={L.stat} onChange={max => stat(i, { max })} />
              <Remove name={s.name || "능력치"} onRemove={() => patch({ stats: stats.filter((_, j) => i !== j) })} />
            </div>
            <TextField label="변화 조건" value={s.hint} onChange={hint => stat(i, { hint })} placeholder="위험을 피하면 5 증가" />
          </fieldset>)}
        </section>
        <section id="game-items" tabIndex={-1} className="scroll-mt-32 space-y-3 border-t pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold">아이템 <span className="ml-1 text-xs text-muted-foreground">{items.length} / {L.items}</span></h3>
            <Button variant="outline" size="sm" type="button" disabled={items.length >= L.items}
              onClick={() => patch({ items: [...items, { name: "", initial: 1, hint: "" }] })}><Plus />아이템 추가</Button>
          </div>
          {items.map((s, i) => <fieldset key={i} className="min-w-0 space-y-2 rounded-xl bg-muted/60 p-3">
            <legend className="sr-only">{i + 1}번째 아이템</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_2.5rem] items-end gap-1 sm:gap-2">
              <TextField label="이름" value={s.name} max={12} onChange={name => item(i, { name })} />
              <NumberField label="시작 수량" value={s.initial} max={L.quantity} onChange={initial => item(i, { initial })} />
              <Remove name={s.name || "아이템"} onRemove={() => patch({ items: items.filter((_, j) => i !== j) })} />
            </div>
            <TextField label="효과와 사용 조건" value={s.hint} onChange={hint => item(i, { hint })} placeholder="사용하면 한 개를 소모해 체력을 30 회복" />
          </fieldset>)}
        </section>
        <div id="game-events" tabIndex={-1} className="scroll-mt-32 space-y-3 border-t pt-4">
          <h3 className="text-[15px] font-semibold">이벤트와 거래</h3>
          {(!enemy || !shop || !quest) && <div className="flex flex-wrap gap-2">
            {!enemy && <Button type="button" variant="outline" size="sm" onClick={() => patch({ enemy: { name: "그림자", condition: "어두운 곳에 혼자 들어갔을 때", traits: "빛을 두려워한다." } })}><Swords />적 추가</Button>}
            {!shop && <Button type="button" variant="outline" size="sm" onClick={() => patch({
              shop: { currency: names.has("골드") ? "" : "골드", initial: 100, location: "마을에 도착하면 상인이 상품을 소개한다." },
            })}><Store />상점 추가</Button>}
            {!quest && <Button type="button" variant="outline" size="sm" onClick={() => patch({ quest: { condition: "숨겨진 단서를 3개 찾는다.", reward: "경험치 100을 얻는다." } })}><ScrollText />퀘스트 추가</Button>}
          </div>}
          {enemy && <Setting label="적" icon={<Swords className="size-4" />} onRemove={() => patch({ enemy: undefined })}>
            <TextField label="적의 이름" value={enemy.name} max={30} onChange={name => patch({ enemy: { ...enemy, name } })} />
            <TextField label="등장 조건" value={enemy.condition} onChange={condition => patch({ enemy: { ...enemy, condition } })} />
            <TextField label="특징과 약점" value={enemy.traits} onChange={traits => patch({ enemy: { ...enemy, traits } })} />
          </Setting>}
          {shop && <Setting label="상점" icon={<Store className="size-4" />} onRemove={() => patch({ shop: undefined })}>
            <TextField label="거래 조건" value={shop.location} onChange={location => patch({ shop: { ...shop, location } })} />
            <div className="grid grid-cols-2 gap-2">
              <TextField label="화폐 이름" value={shop.currency} max={12} onChange={currency => patch({ shop: { ...shop, currency } })} />
              <NumberField label="시작 금액" value={shop.initial} max={L.money} onChange={initial => patch({ shop: { ...shop, initial } })} />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">위에 추가한 아이템 중 판매할 상품에 가격을 적어 주세요. 0으로 두면 판매하지 않아요.</p>
            <div className="grid grid-cols-2 gap-2">
              {items.map((s, i) => <NumberField key={i} label={`${s.name || (i + 1) + "번째 아이템"} 가격`} value={s.price ?? 0} max={L.money} onChange={price => item(i, { price })} />)}
            </div>
          </Setting>}
          {quest && <Setting label="퀘스트" icon={<ScrollText className="size-4" />} onRemove={() => patch({ quest: undefined })}>
            <TextField label="완료 조건" value={quest.condition} onChange={condition => patch({ quest: { ...quest, condition } })} />
            <TextField label="완료 보상" value={quest.reward} onChange={reward => patch({ quest: { ...quest, reward } })} />
          </Setting>}
        </div>
      </div>
      {hud && <div className="space-y-2">
        <h3 className="text-[15px] font-semibold">시작 화면 미리보기</h3>
        <StatusWindowPanel statusWindow={hud} values={initialStatusWindow(hud)} />
      </div>}
    </section>
  );
}

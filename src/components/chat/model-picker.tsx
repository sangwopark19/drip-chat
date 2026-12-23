"use client";

import { useEffect, useId, useState } from "react";
import { Check, ChevronDown, Infinity as InfinityIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FREE_DAILY_LIMIT, FREE_MEMORY_LIMIT, POINT_NAME } from "@/lib/config";
import type { FreeReplies } from "@/lib/free-replies";
import { cn } from "@/lib/utils";
import type { ChatModelInfo, ChatPass } from "./types";

const TIER_LABEL: Record<string, string> = { free: "무료", standard: "스탠다드", premium: "프리미엄" };

const BADGE: Record<string, { label: string; className: string }> = {
  new: { label: "NEW", className: "bg-sky-500/15 text-sky-800 dark:text-sky-300" },
  hot: { label: "HOT", className: "bg-rose-500/15 text-rose-800 dark:text-rose-300" },
  best: { label: "BEST", className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  sale: { label: "할인", className: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" },
};

export function costLabel(cost: number) {
  return cost === 0 ? "무료" : `${cost.toLocaleString()}${POINT_NAME}`;
}

/** 남은 시간: 2일 3시간 / 3시간 20분 / 12분 */
export function remainingLabel(expiresAt: string, now = Date.now()) {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return "곧 종료";
  const min = Math.floor(ms / 60_000);
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  const mins = min % 60;
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${mins}분`;
  return `${Math.max(mins, 1)}분`;
}

/** 무제한 이용권 남은 시간 (1분마다 갱신) */
export function useUnlimitedPass(passes: ChatPass[]) {
  const unlimited = passes.filter((p) => p.kind === "unlimited").sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0];
  const expiresAt = unlimited?.expiresAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (!unlimited || new Date(unlimited.expiresAt).getTime() <= now) return null;
  return { expiresAt: unlimited.expiresAt, remaining: remainingLabel(unlimited.expiresAt, now) };
}

type ListProps = {
  models: ChatModelInfo[];
  value: string;
  onChange: (id: string) => void;
  recommendedId: string | null;
  passes: ChatPass[];
  /** 출석한 날의 무료 답변 (운영하지 않으면 null) */
  freeReply?: FreeReplies | null;
  /** 지금 방·기기 설정 그대로 이 모델에 한 번 보낼 때의 값 (길이·생각·유저노트·세부기억 포함) */
  priceOf: (model: ChatModelInfo) => number;
};

/** 무료 답변 안내 한 줄. 어느 모델에서 오늘 몇 번 쓸 수 있는지, 그 뒤에는 얼마인지(after) 함께 알린다. */
function freeReplyNote(free: FreeReplies, after: number) {
  if (!free.ready) return `출석한 날 하루 ${free.limit}회 무료`;
  return free.left > 0 ? `오늘 무료 답변 ${free.left}회 남음 · 다 쓰면 ${costLabel(after)}` : "오늘 무료 답변을 모두 썼어요";
}

/** 모델 목록 (선택 팝오버·"모델 바꿔서 다시 생성"에서 함께 쓴다) */
export function ModelList({ models, value, onChange, recommendedId, passes, freeReply, priceOf }: ListProps) {
  const pass = useUnlimitedPass(passes);
  const tiers = ["free", "standard", "premium"].filter((t) => models.some((m) => m.tier === t));
  const others = models.filter((m) => !["free", "standard", "premium"].includes(m.tier));
  const groups = [...tiers.map((t) => ({ key: t, label: TIER_LABEL[t], items: models.filter((m) => m.tier === t) }))];
  if (others.length) groups.push({ key: "etc", label: "기타", items: others });

  return (
    <div className="flex flex-col gap-1">
      <p className="px-2 pt-1 text-xs text-muted-foreground">지금 설정으로 메시지 1회에 나가는 값이에요.</p>
      {pass && (
        <div className="mb-1 flex items-center gap-2 rounded-lg bg-primary/10 px-2.5 py-2 text-xs text-primary">
          <InfinityIcon className="size-4 shrink-0" />
          <span>
            무제한 이용권 사용 중 · 남은 시간 <b>{pass.remaining}</b>
          </span>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.key}>
          <p className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">{g.label}</p>
          {g.items.map((m) => {
            const covered = Boolean(pass) && m.tier === "standard";
            const free = !covered && freeReply?.modelId === m.id ? freeReply : null;
            const freeNow = Boolean(free?.ready && free.left > 0);
            const badge = BADGE[m.badge];
            const selected = m.id === value;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChange(m.id)}
                className={cn("flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent", selected && "bg-accent")}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="truncate text-sm font-medium">{m.name}</span>
                    {m.id === recommendedId && (
                      <span className="rounded bg-primary/15 px-1.5 py-px text-[10px] font-bold text-primary">권장</span>
                    )}
                    {badge && <span className={cn("rounded px-1.5 py-px text-[10px] font-bold", badge.className)}>{badge.label}</span>}
                    {selected && <span className="text-[10px] font-medium text-muted-foreground">사용 중</span>}
                  </div>
                  {m.description && <p className="line-clamp-2 text-xs text-muted-foreground">{m.description}</p>}
                  {covered && <p className="mt-0.5 text-[11px] text-primary">무제한 이용권 적용 · 모델 값 없음</p>}
                  {free && <p className="mt-0.5 text-[11px] text-emerald-800 dark:text-emerald-300">{freeReplyNote(free, m.cost + priceOf(m))}</p>}
                  {m.cost === 0 && (
                    <p className="mt-0.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                      하루 {FREE_DAILY_LIMIT}회까지 무료 · 최근 대화 {FREE_MEMORY_LIMIT}개까지 기억
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end">
                  {freeNow ? (
                    <span className="text-[11px] text-muted-foreground line-through">{costLabel(m.cost + priceOf(m))}</span>
                  ) : m.badge === "sale" && m.listCost && m.listCost > m.cost && (
                    <span className="text-[11px] text-muted-foreground line-through">{costLabel(m.listCost + priceOf(m) - (covered ? 0 : m.cost))}</span>
                  )}
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      priceOf(m) === 0 ? "text-emerald-800 dark:text-emerald-300" : "text-primary",
                    )}
                  >
                    {costLabel(priceOf(m))}
                  </span>
                </div>
                {selected && <Check className="mt-0.5 size-4 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ModelPicker({
  disabled,
  ...props
}: ListProps & {
  disabled?: boolean;
}) {
  const pickerId = useId();
  const [open, setOpen] = useState(false);
  const selected = props.models.find((m) => m.id === props.value) ?? props.models[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        className="flex min-h-8 min-w-0 items-center gap-1 rounded-md font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
        id={pickerId}
        aria-label="모델 선택"
        aria-labelledby={`${pickerId}-value ${pickerId}`}
      >
        <span id={`${pickerId}-value`} className="truncate">{selected?.name ?? "모델"}</span>
        <ChevronDown className="size-3.5 shrink-0" />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto p-2">
        <ModelList
          {...props}
          onChange={(id) => {
            props.onChange(id);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

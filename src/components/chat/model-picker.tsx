"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Cpu, Infinity as InfinityIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FREE_DAILY_LIMIT, FREE_MEMORY_LIMIT, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { ChatModelInfo, ChatPass } from "./types";

const TIER_LABEL: Record<string, string> = { free: "무료", standard: "스탠다드", premium: "프리미엄" };

const BADGE: Record<string, { label: string; className: string }> = {
  new: { label: "NEW", className: "bg-sky-500/15 text-sky-300" },
  hot: { label: "HOT", className: "bg-rose-500/15 text-rose-300" },
  best: { label: "BEST", className: "bg-amber-500/15 text-amber-300" },
  sale: { label: "할인", className: "bg-emerald-500/15 text-emerald-300" },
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
};

/** 모델 목록 (선택 팝오버·"모델 바꿔서 다시 생성"에서 함께 쓴다) */
export function ModelList({ models, value, onChange, recommendedId, passes }: ListProps) {
  const pass = useUnlimitedPass(passes);
  const tiers = ["free", "standard", "premium"].filter((t) => models.some((m) => m.tier === t));
  const others = models.filter((m) => !["free", "standard", "premium"].includes(m.tier));
  const groups = [...tiers.map((t) => ({ key: t, label: TIER_LABEL[t], items: models.filter((m) => m.tier === t) }))];
  if (others.length) groups.push({ key: "etc", label: "기타", items: others });

  return (
    <div className="flex flex-col gap-1">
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
                  {covered && <p className="mt-0.5 text-[11px] text-primary">무제한 이용권 적용 · 기본 차감 없음</p>}
                  {m.cost === 0 && (
                    <p className="mt-0.5 text-[11px] text-emerald-400">
                      하루 {FREE_DAILY_LIMIT}회까지 무료 · 최근 대화 {FREE_MEMORY_LIMIT}개까지 기억
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end">
                  {m.badge === "sale" && m.listCost && m.listCost > m.cost && (
                    <span className="text-[11px] text-muted-foreground line-through">{costLabel(m.listCost)}</span>
                  )}
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      m.cost === 0 ? "text-emerald-400" : covered ? "text-muted-foreground line-through" : "text-primary",
                    )}
                  >
                    {costLabel(m.cost)}
                  </span>
                </div>
                {selected && <Check className="mt-0.5 size-4 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      ))}
      {!pass && models.some((m) => m.tier === "standard") && (
        <Link href="/store?tab=pass" className="mt-1 rounded-lg px-2 py-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground">
          무제한 이용권이 있으면 스탠다드 모델을 기본 차감 없이 쓸 수 있어요 →
        </Link>
      )}
    </div>
  );
}

export function ModelPicker({
  disabled,
  ...props
}: ListProps & {
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = props.models.find((m) => m.id === props.value) ?? props.models[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        className="flex h-8 min-w-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 text-xs font-semibold text-primary disabled:opacity-50"
        aria-label="모델 선택"
      >
        <Cpu className="size-3.5 shrink-0" />
        <span className="max-w-24 truncate sm:max-w-32">{selected?.name ?? "모델"}</span>
        <ChevronDown className="size-3.5 shrink-0" />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-[60vh] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto p-2">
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

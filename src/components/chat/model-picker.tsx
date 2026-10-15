"use client";

import { Check, ChevronDown, Cpu } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PublicModel } from "@/lib/ai/models";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

const TIER_LABEL: Record<string, string> = { free: "무료", standard: "일반", premium: "프리미엄" };

export function costLabel(cost: number) {
  return cost === 0 ? "무료" : `${cost}${POINT_NAME}`;
}

export function ModelPicker({
  models,
  value,
  onChange,
}: {
  models: PublicModel[];
  value: string;
  onChange: (id: string) => void;
}) {
  const selected = models.find((m) => m.id === value) ?? models[0];
  const tiers = ["free", "standard", "premium"].filter((t) => models.some((m) => m.tier === t));
  return (
    <Popover>
      <PopoverTrigger
        className="flex h-8 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 text-xs font-semibold text-primary"
        aria-label="모델 선택"
      >
        <Cpu className="size-3.5" />
        <span className="max-w-28 truncate">{selected?.name ?? "모델"}</span>
        <ChevronDown className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-[60vh] w-80 overflow-y-auto p-2">
        {tiers.map((tier) => (
          <div key={tier} className="mb-1">
            <p className="px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">{TIER_LABEL[tier] ?? tier}</p>
            {models
              .filter((m) => m.tier === tier)
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChange(m.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent",
                    m.id === selected?.id && "bg-accent",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{m.name}</p>
                    {m.description && <p className="truncate text-xs text-muted-foreground">{m.description}</p>}
                  </div>
                  <span className={cn("shrink-0 text-xs font-semibold", m.cost === 0 ? "text-emerald-400" : "text-primary")}>
                    {costLabel(m.cost)}
                  </span>
                  {m.id === selected?.id && <Check className="size-4 shrink-0 text-primary" />}
                </button>
              ))}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

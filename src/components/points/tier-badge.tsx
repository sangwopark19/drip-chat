import { cn } from "@/lib/utils";

export const TIER_LABELS: Record<string, string> = { free: "무료", standard: "스탠다드", premium: "프리미엄" };

const TIER_STYLES: Record<string, string> = {
  free: "bg-emerald-500/15 text-emerald-400",
  standard: "bg-sky-500/15 text-sky-400",
  premium: "bg-brand text-white",
};

export function TierBadge({ tier, className }: { tier: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold",
        TIER_STYLES[tier] ?? "bg-muted text-muted-foreground",
        className,
      )}
    >
      {TIER_LABELS[tier] ?? tier}
    </span>
  );
}

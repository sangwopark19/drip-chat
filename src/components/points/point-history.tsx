import { CalendarCheck, Coins, Gift, MessageCircle, RotateCcw, Shield, Sparkles, type LucideIcon } from "lucide-react";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

export type PointHistoryItem = {
  id: string;
  type: string;
  description: string;
  amount: number;
  balanceAfter: number;
  createdAt: Date;
};

const TYPES: Record<string, { label: string; icon: LucideIcon }> = {
  signup: { label: "가입 보너스", icon: Gift },
  checkin: { label: "출석 체크", icon: CalendarCheck },
  charge: { label: "충전", icon: Coins },
  chat: { label: "채팅", icon: MessageCircle },
  refund: { label: "환불", icon: RotateCcw },
  admin: { label: "운영 지급", icon: Shield },
  generate: { label: "AI 생성", icon: Sparkles },
};

const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function PointHistory({ items }: { items: PointHistoryItem[] }) {
  if (items.length === 0) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">아직 이용 내역이 없어요.</p>;
  }
  return (
    <ul className="divide-y rounded-2xl border">
      {items.map((tx) => {
        const meta = TYPES[tx.type] ?? { label: tx.type, icon: Coins };
        const Icon = meta.icon;
        const positive = tx.amount > 0;
        return (
          <li key={tx.id} className="flex items-center gap-3 px-4 py-3">
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full",
                positive ? "bg-emerald-500/12 text-emerald-400" : "bg-rose-500/12 text-rose-400",
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="truncate text-sm font-medium">
                {meta.label}
                {tx.description && tx.description !== meta.label && (
                  <span className="font-normal text-muted-foreground"> · {tx.description}</span>
                )}
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">{dateFormat.format(tx.createdAt)}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
              <span className={cn("text-sm font-semibold", positive ? "text-emerald-400" : "text-rose-400")}>
                {positive ? "+" : ""}
                {tx.amount.toLocaleString()}
              </span>
              <span className="text-[11px] text-muted-foreground">
                잔액 {tx.balanceAfter.toLocaleString()}
                {POINT_NAME}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

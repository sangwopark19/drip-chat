import { Gift, MessageCircle, RotateCcw, Shield, ShoppingBag, UserPlus, Wallet, type LucideIcon } from "lucide-react";
import { STAR_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

export type StarHistoryItem = {
  id: string;
  type: string;
  description: string;
  amount: number;
  balanceAfter: number;
  createdAt: Date;
};

const TYPES: Record<string, { label: string; icon: LucideIcon }> = {
  chat: { label: "대화 수익", icon: MessageCircle },
  donation: { label: "후원", icon: Gift },
  exchange: { label: "플로린샵 교환", icon: ShoppingBag },
  payout: { label: "정산 신청", icon: Wallet },
  refund: { label: "환급", icon: RotateCcw },
  admin: { label: "운영 조정", icon: Shield },
  fan: { label: "팬 유입", icon: UserPlus },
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

/** 먼저 보이는 줄 수. 나머지는 접어 아래의 정산 기준이 너무 멀어지지 않게 한다 */
const FIRST = 10;

export function StarHistory({ items }: { items: StarHistoryItem[] }) {
  if (!items.length) {
    return <p className="text-sub text-muted-foreground">아직 {STAR_NAME} 내역이 없어요.</p>;
  }
  const rest = items.slice(FIRST);
  return (
    <div className="-my-3 flex flex-col divide-y divide-border/60">
      <HistoryRows items={items.slice(0, FIRST)} />
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer py-3.5 text-sub font-semibold text-muted-foreground hover:text-foreground">지난 내역 {rest.length}건</summary>
          <HistoryRows items={rest} />
        </details>
      )}
    </div>
  );
}

function HistoryRows({ items }: { items: StarHistoryItem[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border/60">
      {items.map((tx) => {
        const meta = TYPES[tx.type] ?? { label: tx.type, icon: Wallet };
        const Icon = meta.icon;
        const positive = tx.amount > 0;
        return (
          <li key={tx.id} className="flex items-center gap-3 py-3">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
            >
              <Icon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="truncate text-body font-medium">
                {meta.label}
                {tx.description && <span className="font-normal text-muted-foreground"> · {tx.description}</span>}
              </p>
              <p className="text-label tabular-nums text-muted-foreground">{dateFormat.format(tx.createdAt)}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
              <span className={cn("text-body font-bold", positive && "text-emerald-400")}>
                {positive ? "+" : ""}
                {tx.amount.toLocaleString()}
              </span>
              <span className="text-label text-muted-foreground">
                잔액 {tx.balanceAfter.toLocaleString()}
                {STAR_NAME}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const PAYOUT_STATUS: Record<string, { label: string; className: string }> = {
  requested: { label: "검토 중", className: "bg-amber-500/15 text-amber-400" },
  paid: { label: "지급 완료", className: "bg-emerald-500/15 text-emerald-400" },
  rejected: { label: "반려 · 환급", className: "bg-destructive/15 text-destructive" },
};

export function PayoutHistory({
  items,
}: {
  items: { id: string; stars: number; withholding: number; net: number; status: string; adminNote: string; createdAt: Date; processedAt: Date | null }[];
}) {
  if (!items.length) return <p className="text-sub text-muted-foreground">아직 정산 신청 내역이 없어요.</p>;
  return (
    <ul className="flex flex-col divide-y divide-border/60 rounded-xl bg-muted/40">
      {items.map((p) => {
        const status = PAYOUT_STATUS[p.status] ?? { label: p.status, className: "bg-muted text-muted-foreground" };
        return (
          <li key={p.id} className="flex items-center gap-3 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-body font-bold tabular-nums">
                {p.stars.toLocaleString()}
                {STAR_NAME}
              </p>
              {/* 2026-11 전 신청은 원천징수를 따로 남기지 않았다(net 0). */}
              {p.net > 0 && (
                <p className="text-label tabular-nums text-muted-foreground">
                  원천징수 {p.withholding.toLocaleString()}원 · 실지급 {p.net.toLocaleString()}원
                </p>
              )}
              <p className="text-label tabular-nums text-muted-foreground">
                신청 {dateFormat.format(p.createdAt)}
                {p.processedAt && ` · 처리 ${dateFormat.format(p.processedAt)}`}
              </p>
              {p.adminNote && <p className="text-label text-muted-foreground">운영팀: {p.adminNote}</p>}
            </div>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-label font-semibold", status.className)}>{status.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

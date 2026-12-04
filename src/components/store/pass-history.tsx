import type { PassHistoryItem, PassState } from "@/lib/queries/wallet";
import { cn } from "@/lib/utils";
import { formatDateTime, formatDay, won } from "./format";

const STATE: Record<PassState, { label: string; className: string }> = {
  active: { label: "사용 중", className: "bg-primary/15 text-primary" },
  queued: { label: "시작 대기", className: "bg-sky-500/15 text-sky-400" },
  expired: { label: "기간 만료", className: "bg-muted text-muted-foreground" },
  refund_held: { label: "환불 확인 중", className: "bg-muted text-muted-foreground" },
  canceled: { label: "취소", className: "bg-rose-500/15 text-rose-400" },
};

export function PassHistoryList({ items }: { items: PassHistoryItem[] }) {
  if (items.length === 0) {
    return <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">아직 이용권을 구매한 적이 없어요.</p>;
  }
  return (
    <ul className="divide-y divide-border/70 rounded-2xl border border-border/70">
      {items.map((item) => {
        const state = STATE[item.state];
        return (
          <li key={item.id} className="flex items-center gap-3 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                {item.name}
                <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", state.className)}>{state.label}</span>
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">
                {formatDay(item.startsAt)} ~ {formatDateTime(item.expiresAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
              <span className="text-sm font-semibold tabular-nums">{item.price !== null ? won(item.price) : "지급"}</span>
              {item.method && <span className="text-[11px] text-muted-foreground">{item.method}</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

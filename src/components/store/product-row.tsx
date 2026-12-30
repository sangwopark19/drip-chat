import type { ReactNode } from "react";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 상점 상품 한 줄. 왼쪽에 받는 것, 오른쪽에 결제 금액 버튼. 충전·이용권·대화방에서 연 상점이 같은 모양을 쓴다. */
export function ProductRow({ recommended, action, children }: { recommended?: boolean; action: ReactNode; children: ReactNode }) {
  return (
    <li className={cn("flex items-center gap-3 rounded-card border bg-card px-4 py-2.5 tabular-nums", recommended && "border-primary")}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 break-keep">{children}</div>
      {action}
    </li>
  );
}

/** 몇 번 더 대화할 수 있는지를 먼저, 받는 크라운을 그 아래에 적는다. count가 없으면(무료 모델만 있을 때) 크라운이 앞에 온다. */
export function ProductAmount({ count, total, bonus, step }: { count: number | null | undefined; total: number; bonus: number; step: number }) {
  const n = (value: number) => value.toLocaleString("ko-KR");
  const crowns = `${n(total)}${POINT_NAME}`;
  const extra = bonus > 0 && <span className="inline-block">(보너스 {n(bonus)}{step > 0 && `, 예상 스텝업 ${n(step)} 포함`})</span>;
  return (
    <>
      <p className="text-name">{count == null ? crowns : `약 ${n(count)}회 대화`}</p>
      {(count != null || extra) && <p className="text-sub text-muted-foreground">{count != null && crowns}{extra}</p>}
    </>
  );
}

/** 상품 줄 오른쪽 버튼의 폭. 금액이 달라도 줄마다 같은 자리에 선다 */
export const PRODUCT_BUTTON = "min-w-[6.75rem] shrink-0";

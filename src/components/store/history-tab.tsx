import { ProgressLink as Link } from "@/components/layout/intent-link";
import { POINT_NAME } from "@/lib/config";
import { getOrders, getPassHistory, HISTORY_FILTERS, listPointHistory, type HistoryFilter } from "@/lib/queries/wallet";
import { cn } from "@/lib/utils";
import { OrderList } from "./order-list";
import { PassHistoryList } from "./pass-history";
import { PointHistoryFeed } from "./point-history-feed";
import { StoreSection } from "./section";
import { storeHref } from "./store-href";

const VIEWS = [
  { value: "points", label: `${POINT_NAME} 내역` },
  { value: "orders", label: "결제 내역" },
  { value: "passes", label: "이용권 이력" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const FILTER_LABEL: Record<HistoryFilter, string> = { all: "전체", earn: "적립", use: "사용", expire: "만료" };

export async function HistoryTab({ userId, view, filter, fromRoom }: { userId: string; fromRoom: boolean; view?: string; filter?: string }) {
  const current: View = VIEWS.some((v) => v.value === view) ? (view as View) : "points";
  const f: HistoryFilter = (HISTORY_FILTERS as readonly string[]).includes(filter ?? "") ? (filter as HistoryFilter) : "all";

  return (
    <div className="flex flex-col gap-4">
      {/* 내역 종류·필터는 탐색 화면(filter-chips segmented)과 같은 회색 바탕 알약 묶음이다. */}
      <nav className="scrollbar-none flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-muted p-1" aria-label="이용 내역 종류">
        {VIEWS.map((v) => (
          <Chip key={v.value} href={storeHref("history", { fromRoom, view: v.value })} active={current === v.value}>
            {v.label}
          </Chip>
        ))}
      </nav>
      {current === "points" && <PointsView userId={userId} filter={f} fromRoom={fromRoom} />}
      {current === "orders" && <OrdersView userId={userId} />}
      {current === "passes" && <PassesView userId={userId} />}
    </div>
  );
}

async function PointsView({ userId, filter, fromRoom }: { userId: string; filter: HistoryFilter; fromRoom: boolean }) {
  const page = await listPointHistory(userId, { filter });
  return (
    <StoreSection
      title={`${POINT_NAME} 내역`}
      description={`쓸 때는 유효기간이 가까운 보너스 ${POINT_NAME}부터 차감돼요(이미지·후원은 충전 ${POINT_NAME}만). 만료된 보너스는 '만료'에서 볼 수 있어요.`}
    >
      <div role="group" aria-label="내역 필터" className="mb-3 flex w-fit max-w-full gap-0.5 rounded-full bg-muted p-1">
        {HISTORY_FILTERS.map((value) => (
          <Chip key={value} small href={storeHref("history", { fromRoom, filter: value })} active={filter === value}>
            {FILTER_LABEL[value]}
          </Chip>
        ))}
      </div>
      <PointHistoryFeed key={filter} filter={filter} initial={page.items} initialCursor={page.nextCursor} />
    </StoreSection>
  );
}

async function OrdersView({ userId }: { userId: string }) {
  const items = await getOrders(userId, 50);
  return (
    <StoreSection title="결제 내역" description="최근 50건 · 충전과 이용권 결제를 모두 보여 드려요. 남은 충전분은 결제마다 환불을 신청할 수 있어요.">
      <OrderList items={items} />
    </StoreSection>
  );
}

async function PassesView({ userId }: { userId: string }) {
  const items = await getPassHistory(userId, 50);
  return (
    <StoreSection title="이용권 이력" description="최근 50건">
      <PassHistoryList items={items} />
    </StoreSection>
  );
}

function Chip({ href, active, small, children }: { href: string; active: boolean; small?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "shrink-0 rounded-full font-medium text-muted-foreground transition hover:text-foreground",
        small ? "px-3 py-1 text-xs" : "px-3.5 py-1.5 text-[13px]",
        active && "bg-background text-foreground shadow-sm",
      )}
    >
      {children}
    </Link>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatDateTime, num } from "@/components/admin/format";
import {
  AdminHeader,
  AdminSkeleton,
  EmptyState,
  FilterChips,
  Pager,
  Pill,
  SearchBox,
  adminHref,
} from "@/components/admin/ui";
import { internalConfig } from "@/lib/mobile/environment";
import { requireAdmin } from "@/lib/session";
import { storeReport, type View } from "@/lib/store/report";

export const metadata: Metadata = { title: "앱 주문 대조" };
const path = "/admin/mobile/orders";
const labels = { open: "미완료", review: "장기 대기·검토", all: "전체" };
const status: Record<string, string> = { pending: "승인 대기", granted: "지급", review: "검토 필요", revoked: "취소" };
const finish: Record<string, string> = {
  none: "완료 대상 없음",
  done: "완료 확인",
  apple_finish: "기기 완료 대기",
  play_consume: "소비 확인 대기",
  play_acknowledge: "기간 승인 대기",
};
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function MobileStoreOrders(props: Props) {
  return (
    <Suspense fallback={<AdminSkeleton rows={3} />}>
      <Report {...props} />
    </Suspense>
  );
}

async function Report({ searchParams }: Props) {
  await requireAdmin();
  if (!process.env.MOBILE_CONFIG) notFound();
  const config = await internalConfig();
  const params = await searchParams;
  const view: View = params.view === "all" || params.view === "review" ? params.view : "open";
  const page = typeof params.page === "string" && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1;
  const q = typeof params.q === "string" ? params.q.trim().toLowerCase() : "";
  if (q && !/^(?:ord_)?[a-f0-9-]{4,36}$/.test(q)) notFound();
  const { items, hasNext } = await storeReport(config, view, page, q);
  return (
    <>
      <AdminHeader
        title="앱 주문 대조"
        description="관리자 화면에서 지급하거나 구매를 완료할 수 없어요."
      />
      <div className="flex flex-wrap justify-between gap-3">
        <FilterChips
          items={Object.entries(labels).map(([key, label]) => ({
            label,
            href: adminHref(path, { view: key, q }),
            active: view === key,
          }))}
        />
        <SearchBox action={path} q={q} hidden={{ view }} placeholder="주문번호 또는 뒤 4자리 이상" />
      </div>
      <p className="text-sm text-muted-foreground">
        15분 이상 미완료거나 검토가 필요한 주문은 원거래를 확인하세요. 사용량에는 후원이 포함돼요.
      </p>
      {items.length === 0 && <EmptyState>조건에 맞는 시험 주문이 없어요.</EmptyState>}
      {items.map((r) => (
        <article key={r.orderId} className="flex flex-col gap-3 rounded-2xl border p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <strong>
              {r.store === "apple" ? "Apple" : "Play"} · {r.paid ? `크라운 ${num(r.paid)} + ${num(r.bonus)}` : "메모리+ 30일"}
            </strong>
            <Pill tone={r.overdue ? "warn" : "default"}>{status[r.state ?? "pending"]}</Pill>
            {r.mismatch && <Pill tone="danger">원장 불일치</Pill>}
            {r.detached && <Pill tone="warn">계정 연결 종료</Pill>}
            <span className="ml-auto tabular-nums">
              {num(r.won)}원 · 취소 {num(r.refunded)}원
            </span>
          </div>
          <p className="break-all font-mono text-xs text-muted-foreground">{r.orderId}</p>
          <p>
            주문 {formatDateTime(r.created)} · 검증 {formatDateTime(r.verified)} · 수신 {num(r.events)}건 · 조정{" "}
            {num(r.adjustments)}건
          </p>
          <p>{finish[r.finish ?? "none"]}</p>
          {r.usage && (
            <div className="rounded-xl bg-muted/50 p-3 leading-6 tabular-nums">
              잔여 {num(r.usage.available)} · 만료 {num(r.usage.expired)} · 예약 {num(r.usage.held)} · 사용 {num(r.usage.used)} · 회수 대상{" "}
              {num(r.usage.revoked)} · 미회수 {num(r.usage.gap)}
              <br />
              후원 {num(r.usage.donated)} 크라운 · 대화 수익 배정 {num(r.stars)} 플로린
            </div>
          )}
        </article>
      ))}
      <Pager page={page} hasNext={hasNext} href={(n) => adminHref(path, { view, q, page: n })} />
    </>
  );
}

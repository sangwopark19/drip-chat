import { Suspense } from "react";
import type { Metadata } from "next";
import { Power, PowerOff } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { CouponCreator } from "@/components/admin/coupon-creator";
import { formatDateTime, num } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, Pager, Pill, TableFrame, UserCell } from "@/components/admin/ui";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { setCouponActive } from "@/lib/actions/admin-site";
import { POINT_NAME } from "@/lib/config";
import { chargeGiftStats } from "@/lib/coupon-gifts";
import { adminCoupons, parsePage } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "쿠폰 관리" };

export default function AdminCouponsPage(props: PageProps<"/admin/coupons">) {
  return (
    <>
      <AdminHeader title="쿠폰" description={`코드를 입력하면 보너스 ${POINT_NAME}을 주거나, 다음 충전에 충전한 만큼 더 주는 쿠폰을 만들고 사용 현황을 봐요.`} action={<CouponCreator />} />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <CouponList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function CouponList({ searchParams }: { searchParams: PageProps<"/admin/coupons">["searchParams"] }) {
  await requireAdmin();
  const page = parsePage((await searchParams).page);
  const { items, hasNext, recent } = await adminCoupons(page);
  const gifts = await chargeGiftStats(items.filter((c) => c.kind === "charge_double").map((c) => c.code));

  return (
    <>
      {items.length === 0 && page === 1 ? (
        <EmptyState>만든 쿠폰이 없어요.</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">쿠폰</TableHead>
                <TableHead className="text-right">보상</TableHead>
                <TableHead>사용</TableHead>
                <TableHead>기간</TableHead>
                <TableHead>상태</TableHead>
                <TableHead className="pr-4 text-right">관리</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((c) => {
                return (
                  <TableRow key={c.code}>
                    <TableCell className="px-4">
                      <div className="flex flex-col">
                        <span className="flex items-center gap-1.5">
                          <code className="font-mono text-sm font-semibold">{c.code}</code>
                          {c.kind === "charge_double" && <Pill tone="primary">충전 2배</Pill>}
                        </span>
                        <span className="text-xs text-muted-foreground">{c.title}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.kind === "charge_double" ? (c.maxBonus === null ? "충전한 만큼" : `최대 ${num(c.maxBonus)}`) : num(c.reward)}
                      <span className="block text-[11px] text-muted-foreground">
                        {c.bonusExpiresDays ? `${c.bonusExpiresDays}일 유효` : "만료 없음"}
                      </span>
                    </TableCell>
                    <TableCell className="min-w-36">
                      <div className="flex flex-col gap-1">
                        <span className="text-sm tabular-nums">
                          {num(c.redeemedCount)}
                          <span className="text-muted-foreground"> / {c.maxRedemptions === null ? "무제한" : num(c.maxRedemptions)}</span>
                        </span>
                        {c.maxRedemptions !== null && <Progress value={Math.min(100, (c.redeemedCount / c.maxRedemptions) * 100)} className="h-1.5" />}
                        {c.kind === "charge_double" && (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            받음 {num(c.redeemedCount)}, 충전에 씀 {num(gifts.get(c.code)?.used ?? 0)}, 더 준 {POINT_NAME} {num(gifts.get(c.code)?.bonus ?? 0)}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div className="flex flex-col">
                        <span>{c.startsAt ? formatDateTime(c.startsAt) : "바로"}</span>
                        <span>~ {c.endsAt ? formatDateTime(c.endsAt) : "기한 없음"}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {c.state === "off" ? (
                        <Pill>비활성</Pill>
                      ) : c.state === "ended" ? (
                        <Pill>기간 종료</Pill>
                      ) : c.state === "soldOut" ? (
                        <Pill tone="warn">소진</Pill>
                      ) : c.state === "scheduled" ? (
                        <Pill tone="info">예정</Pill>
                      ) : (
                        <Pill tone="success">사용 가능</Pill>
                      )}
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {c.active ? (
                        <ActionButton
                          action={setCouponActive.bind(null, c.code, false)}
                          confirm={{ title: `${c.code} 쿠폰을 끌까요?`, description: "끄면 새로 받을 수 없어요. 충전 2배 쿠폰은 받아 둔 회원도 새 결제에서 고를 수 없고, 이미 고른 결제와 받은 보상은 그대로예요.", confirmLabel: "비활성화" }}
                          destructive
                          success="쿠폰을 비활성화했어요"
                        >
                          <PowerOff /> 비활성화
                        </ActionButton>
                      ) : (
                        <ActionButton action={setCouponActive.bind(null, c.code, true)} success="쿠폰을 다시 켰어요">
                          <Power /> 다시 켜기
                        </ActionButton>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => adminHref("/admin/coupons", { page: p })} />

      <AdminSection title="최근 사용 내역" description="모든 쿠폰을 최근에 받은 30건이에요. 충전 2배 쿠폰은 받은 시각이고, 쓴 결제는 주문에서 확인해요.">
        {recent.length === 0 ? (
          <EmptyState>아직 쿠폰을 쓴 사용자가 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[520px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">사용자</TableHead>
                  <TableHead>쿠폰</TableHead>
                  <TableHead className="pr-4">일시</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((r) => (
                  <TableRow key={`${r.code}:${r.userId}`}>
                    <TableCell className="px-4">
                      <UserCell id={r.userId} name={r.userName} email={r.userEmail} />
                    </TableCell>
                    <TableCell>
                      <code className="font-mono text-xs">{r.code}</code>
                    </TableCell>
                    <TableCell className="pr-4 text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>
    </>
  );
}

import { Suspense } from "react";
import type { Metadata } from "next";
import { Check, Undo2 } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime, num } from "@/components/admin/format";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Pill, TableFrame, UserCell } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAYOUT_STATUS_LABEL } from "@/lib/actions/admin-options";
import { processPayout } from "@/lib/actions/admin-ops";
import { STAR_NAME } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { adminPayouts, parsePage, PAYOUT_STATUSES, pick, type PayoutStatus } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "정산 관리" };

export default function AdminPayoutsPage(props: PageProps<"/admin/payouts">) {
  return (
    <>
      <AdminHeader
        title="정산"
        description={`본인인증을 마친 제작자에게만 송금해 주세요. 신청 시 차감한 ${STAR_NAME}은 반려하면 그대로 돌려줘요.`}
      />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <PayoutList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function PayoutList({ searchParams }: { searchParams: PageProps<"/admin/payouts">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = pick(sp.status, PAYOUT_STATUSES, "requested");
  const page = parsePage(sp.page);
  const { items, hasNext } = await adminPayouts(status, page);
  const href = (patch: { status?: PayoutStatus; page?: number }) => {
    const s = patch.status ?? status;
    return adminHref("/admin/payouts", { status: s === "requested" ? "" : s, page: patch.page ?? 1 });
  };

  return (
    <>
      <FilterChips items={PAYOUT_STATUSES.map((s) => ({ label: PAYOUT_STATUS_LABEL[s], href: href({ status: s }), active: s === status }))} />
      {items.length === 0 ? (
        <EmptyState>{status === "requested" ? "처리할 정산 신청이 없어요." : "해당하는 신청이 없어요."}</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">제작자</TableHead>
                <TableHead className="text-right">신청 {STAR_NAME}</TableHead>
                <TableHead className="text-right">실지급액 (원천징수)</TableHead>
                <TableHead>신청 메모</TableHead>
                <TableHead>{status === "requested" ? "신청일" : "처리일"}</TableHead>
                <TableHead className="pr-4 text-right">{status === "requested" ? "처리" : "운영 메모"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="px-4">
                    {p.userId && p.userName ? (
                      <div className="flex flex-col gap-0.5">
                        <UserCell id={p.userId} name={p.userName} email={p.userEmail} />
                        <span className="text-[11px] text-muted-foreground">
                          {gradeInfo(p.creatorGrade ?? "").label} · 현재 잔액 {num(p.balance ?? 0)} {STAR_NAME}
                        </span>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">탈퇴한 회원</span>
                    )}
                    {status === "requested" && (
                      <Pill tone={p.identityVerified ? "success" : "warn"}>{p.identityVerified ? "본인인증 완료" : "본인인증 미확인 · 송금 보류"}</Pill>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{num(p.stars)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {/* 2026-11 전 신청은 원천징수를 남기지 않았다(net 0, 그때는 1플로린 = 1원) */}
                    {num(p.net > 0 ? p.net : p.stars)}원
                    {p.withholding > 0 && <span className="block text-xs text-muted-foreground">원천징수 {num(p.withholding)}원</span>}
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal text-xs text-muted-foreground">{p.note || "-"}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(status === "requested" ? p.createdAt : p.processedAt)}
                  </TableCell>
                  <TableCell className="pr-4">
                    {status === "requested" ? (
                      <div className="flex justify-end gap-1.5">
                        <ActionButton
                          action={processPayout.bind(null, p.id, "paid")}
                          disabled={!p.identityVerified}
                          variant="default"
                          confirm={{
                            title: "지급 완료 처리",
                            description: `${p.userName ?? "탈퇴한 회원"}님에게 ${num(p.net > 0 ? p.net : p.stars)}원(원천징수 ${num(p.withholding)}원 뺀 금액)을 송금한 뒤에 눌러 주세요. 제작자에게 지급 알림이 가요.`,
                            confirmLabel: "지급 완료",
                          }}
                          note={{ label: "운영 메모", placeholder: "송금 일자·참조 번호 등" }}
                          success="지급 완료로 처리했어요"
                        >
                          <Check /> 지급 완료
                        </ActionButton>
                        <ActionButton
                          action={processPayout.bind(null, p.id, "rejected")}
                          confirm={{
                            title: "정산 신청 반려",
                            description: `신청한 ${num(p.stars)} ${STAR_NAME}을 돌려주고 사유를 알려요.`,
                            confirmLabel: "반려",
                          }}
                          note={{ label: "반려 사유", required: true, placeholder: "제작자 알림에 보여요" }}
                          destructive
                          success={`반려하고 ${STAR_NAME}을 돌려줬어요`}
                        >
                          <Undo2 /> 반려
                        </ActionButton>
                      </div>
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        <Pill tone={p.status === "paid" ? "success" : "danger"}>{PAYOUT_STATUS_LABEL[p.status] ?? p.status}</Pill>
                        {p.adminNote && <span className="max-w-56 truncate text-xs text-muted-foreground" title={p.adminNote}>{p.adminNote}</span>}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => href({ page: p })} />
    </>
  );
}

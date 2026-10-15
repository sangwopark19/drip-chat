import { Suspense } from "react";
import type { Metadata } from "next";
import { Check, X } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { AdultVerifyForm } from "@/components/admin/adult-verify-form";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Panel, Pill, TableFrame, UserCell } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { reviewAdultVerification } from "@/lib/actions/admin-ops";
import { kstDay } from "@/lib/points";
import { adminAdultRequests, parsePage, pick, REVIEW_STATUSES, type ReviewStatus } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "성인 인증 관리" };

const STATUS_LABEL: Record<ReviewStatus, string> = { pending: "대기", approved: "승인", rejected: "반려" };

export default function AdminAdultPage(props: PageProps<"/admin/adult">) {
  return (
    <>
      <AdminHeader
        title="성인 인증"
        description="본인인증 서비스 연동 전까지 운영자가 신청을 확인해 승인해요. 신분 확인을 마친 사용자만 승인하세요."
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <AdultRequests searchParams={props.searchParams} />
      </Suspense>
      <AdminSection title="이메일로 직접 지정" description="신청 없이 승인하거나 해제할 때 써요. 해제하면 성인 콘텐츠 보기도 함께 꺼져요.">
        <Panel>
          <AdultVerifyForm />
        </Panel>
      </AdminSection>
    </>
  );
}

async function AdultRequests({ searchParams }: { searchParams: PageProps<"/admin/adult">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const status = pick(sp.status, REVIEW_STATUSES, "pending");
  const page = parsePage(sp.page);
  const { items, hasNext } = await adminAdultRequests(status, page);
  const year = Number(kstDay().slice(0, 4));
  const href = (patch: { status?: ReviewStatus; page?: number }) => {
    const s = patch.status ?? status;
    return adminHref("/admin/adult", { status: s === "pending" ? "" : s, page: patch.page ?? 1 });
  };

  return (
    <AdminSection title="인증 신청">
      <FilterChips items={REVIEW_STATUSES.map((s) => ({ label: STATUS_LABEL[s], href: href({ status: s }), active: s === status }))} />
      {items.length === 0 ? (
        <EmptyState>{status === "pending" ? "기다리는 신청이 없어요." : "해당하는 신청이 없어요."}</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">사용자</TableHead>
                <TableHead>출생연도</TableHead>
                <TableHead>신청일</TableHead>
                <TableHead>{status === "pending" ? "현재 상태" : "처리"}</TableHead>
                <TableHead className="pr-4 text-right">{status === "pending" ? "처리" : "메모"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((r) => {
                const diff = year - r.birthYear;
                const profileYear = r.birthDate ? Number(r.birthDate.slice(0, 4)) : null;
                return (
                  <TableRow key={r.id}>
                    <TableCell className="px-4">
                      <UserCell id={r.userId} name={r.userName} email={r.userEmail} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="tabular-nums">
                          {r.birthYear}년생 <span className="text-xs text-muted-foreground">(만 {Math.max(diff - 1, 0)}~{diff}세)</span>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {diff >= 19 ? <Pill tone="success">성인 연령</Pill> : <Pill tone="danger">미성년 연령</Pill>}
                          {profileYear !== null && profileYear !== r.birthYear && <Pill tone="warn">프로필 생년({profileYear})과 다름</Pill>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                    <TableCell>
                      {status === "pending" ? (
                        r.adultVerified ? (
                          <Pill tone="info">이미 인증됨</Pill>
                        ) : (
                          <Pill>미인증</Pill>
                        )
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {r.reviewerName ?? "운영자"} · {formatDateTime(r.reviewedAt)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="pr-4">
                      {status === "pending" ? (
                        <div className="flex justify-end gap-1.5">
                          <ActionButton
                            action={reviewAdultVerification.bind(null, r.id, "approved")}
                            variant="default"
                            confirm={{
                              title: `${r.userName}님 성인 인증 승인`,
                              description: "신분 확인을 마쳤을 때만 승인하세요. 승인하면 성인 콘텐츠를 켤 수 있게 돼요.",
                              confirmLabel: "승인",
                            }}
                            note={{ label: "메모", placeholder: "확인한 방법 등 (내부 기록)" }}
                            success="성인 인증을 승인했어요"
                          >
                            <Check /> 승인
                          </ActionButton>
                          <ActionButton
                            action={reviewAdultVerification.bind(null, r.id, "rejected")}
                            confirm={{ title: `${r.userName}님 신청 반려`, confirmLabel: "반려" }}
                            note={{ label: "반려 사유", required: true, placeholder: "사용자 알림에 보여요" }}
                            destructive
                            success="신청을 반려했어요"
                          >
                            <X /> 반려
                          </ActionButton>
                        </div>
                      ) : (
                        <p className="max-w-56 truncate text-right text-xs text-muted-foreground" title={r.note}>
                          {r.note || "-"}
                        </p>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => href({ page: p })} />
    </AdminSection>
  );
}

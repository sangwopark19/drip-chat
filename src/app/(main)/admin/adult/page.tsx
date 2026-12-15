import { Suspense } from "react";
import type { Metadata } from "next";
import { AdultVerifyForm } from "@/components/admin/adult-verify-form";
import { formatDateTime } from "@/components/admin/format";
import {
  AdminHeader,
  AdminSection,
  AdminSkeleton,
  adminHref,
  EmptyState,
  FilterChips,
  Pager,
  Panel,
  Pill,
  type PillTone,
  StatCard,
  TableFrame,
  UserCell,
} from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { activeIdentityProvider } from "@/lib/identity/providers";
import { adminIdentityVerifications, IDENTITY_FILTERS, type IdentityFilter, parsePage, pick } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "성인 인증 관리" };

const FILTER_LABEL: Record<IdentityFilter, string> = { all: "전체", verified: "인증", rejected: "거절", failed: "실패·취소·만료" };

const STATUS: Record<string, { label: string; tone: PillTone }> = {
  verified: { label: "인증", tone: "success" },
  minor: { label: "나이 기준 미달", tone: "danger" },
  duplicate: { label: "다른 계정에서 인증", tone: "warn" },
  mismatch: { label: "명의 다름", tone: "warn" },
  cancelled: { label: "취소", tone: "default" },
  failed: { label: "실패", tone: "default" },
  expired: { label: "시간 초과", tone: "default" },
  requested: { label: "진행 중", tone: "info" },
};

export default function AdminAdultPage(props: PageProps<"/admin/adult">) {
  return (
    <>
      <AdminHeader
        title="성인 인증"
        description="성인 인증은 휴대폰 본인확인으로만 하고 1년마다 다시 확인해요. 운영자는 인증을 줄 수 없고 해제만 할 수 있어요."
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <IdentityRecords searchParams={props.searchParams} />
      </Suspense>
      <AdminSection title="성인 인증 해제" description="해제하면 성인 콘텐츠 보기도 함께 꺼져요. 본인은 휴대폰 본인확인으로 다시 인증할 수 있어요.">
        <Panel>
          <AdultVerifyForm />
        </Panel>
      </AdminSection>
    </>
  );
}

async function IdentityRecords({ searchParams }: { searchParams: PageProps<"/admin/adult">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const filter = pick(sp.filter, IDENTITY_FILTERS, "all");
  const page = parsePage(sp.page);
  const { items, hasNext, summary } = await adminIdentityVerifications(filter, page);
  const provider = activeIdentityProvider();
  const href = (patch: { filter?: IdentityFilter; page?: number }) => {
    const f = patch.filter ?? filter;
    return adminHref("/admin/adult", { filter: f === "all" ? "" : f, page: patch.page ?? 1 });
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="성인 인증 유효" value={summary?.valid ?? 0} />
        <StatCard label="30일 안에 만료" value={summary?.expiring ?? 0} tone={summary?.expiring ? "warn" : "default"} />
        <StatCard label="만료(재인증 필요)" value={summary?.expired ?? 0} />
        <StatCard label="예전 승인(무효)" value={summary?.legacy ?? 0} sub="출생연도 신청·관리자 승인" />
      </div>
      <p className="text-xs text-muted-foreground">
        본인확인 업체: {provider ? provider.label : "설정 안 됨(IDENTITY_PROVIDER) — 이용자 화면에서 '준비 중'으로 보여요"}
      </p>
      <AdminSection title="본인확인 기록">
        <FilterChips items={IDENTITY_FILTERS.map((f) => ({ label: FILTER_LABEL[f], href: href({ filter: f }), active: f === filter }))} />
        {items.length === 0 ? (
          <EmptyState>본인확인 기록이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">사용자</TableHead>
                  <TableHead>결과</TableHead>
                  <TableHead>구분</TableHead>
                  <TableHead>요청</TableHead>
                  <TableHead className="pr-4">지금 상태</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => {
                  const status = STATUS[r.status] ?? { label: r.status, tone: "default" as const };
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="px-4">
                        <UserCell id={r.userId} name={r.userName} email={r.userEmail} />
                      </TableCell>
                      <TableCell>
                        <Pill tone={status.tone}>{status.label}</Pill>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {r.purpose === "creator" ? "제작자 본인인증" : r.purpose === "reverify" ? "성인 재확인" : "성인 인증"} · {r.provider}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                      <TableCell className="pr-4">
                        {r.adultValid ? <Pill tone="success">성인 인증 유효</Pill> : r.identityVerified ? <Pill>본인인증 완료</Pill> : <Pill>미인증</Pill>}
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
    </>
  );
}

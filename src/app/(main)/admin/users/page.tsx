import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminLink as Link } from "@/components/admin/navigation";
import { formatDay, num } from "@/components/admin/format";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Pill, SearchBox, TableFrame } from "@/components/admin/ui";
import { GradeBadge } from "@/components/badges/user-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { gradeInfo } from "@/lib/creator";
import { isSuspended } from "@/lib/moderation";
import { adminUsers, param, parsePage, pick, USER_FILTERS, type UserFilter } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "사용자 관리" };

const FILTER_LABEL: Record<UserFilter, string> = {
  all: "전체",
  admin: "관리자",
  suspended: "이용 정지",
  adult: "성인 인증",
  creator: "제작자",
};

export default function AdminUsersPage(props: PageProps<"/admin/users">) {
  return (
    <>
      <AdminHeader title="사용자" description="이메일·닉네임으로 찾아 지갑·권한·이용 정지를 관리해요." />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <UsersList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function UsersList({ searchParams }: { searchParams: PageProps<"/admin/users">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = param(sp.q, 100);
  const filter = pick(sp.filter, USER_FILTERS, "all");
  const page = parsePage(sp.page);
  const { items, hasNext } = await adminUsers({ q, filter, page });
  const href = (patch: { filter?: string; page?: number }) =>
    adminHref("/admin/users", { q, filter: patch.filter ?? (filter === "all" ? "" : filter), page: patch.page ?? 1 });

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchBox action="/admin/users" q={q} placeholder="이메일, 닉네임 또는 사용자 ID" hidden={{ filter: filter === "all" ? "" : filter }} />
        <FilterChips
          items={USER_FILTERS.map((f) => ({ label: FILTER_LABEL[f], href: href({ filter: f === "all" ? "" : f }), active: f === filter }))}
        />
      </div>

      {items.length === 0 ? (
        <EmptyState>{q ? `'${q}'에 맞는 사용자가 없어요.` : "사용자가 없어요."}</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">사용자</TableHead>
                <TableHead>가입일</TableHead>
                <TableHead className="text-right">크라운</TableHead>
                <TableHead className="text-right">플로린</TableHead>
                <TableHead>제작자</TableHead>
                <TableHead>역할</TableHead>
                <TableHead className="pr-4">상태</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="px-4">
                    <Link prefetch={false} href={`/admin/users/${u.id}`} className="flex min-w-0 items-center gap-2.5 hover:underline">
                      <Avatar className="size-8">
                        {u.image && <AvatarImage src={u.image} alt="" />}
                        <AvatarFallback className="text-xs">{u.name.slice(0, 1)}</AvatarFallback>
                      </Avatar>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{u.name}</span>
                        <span className="truncate text-xs text-muted-foreground">{u.email}</span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatDay(u.createdAt)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(u.points)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(u.stars)}</TableCell>
                  <TableCell>
                    {u.creatorGrade === "none" ? (
                      <span className="text-muted-foreground">-</span>
                    ) : (
                      <GradeBadge grade={{ id: u.creatorGrade, label: gradeInfo(u.creatorGrade).label }} />
                    )}
                  </TableCell>
                  <TableCell>{u.role === "admin" ? <Pill tone="primary">관리자</Pill> : <span className="text-muted-foreground">일반</span>}</TableCell>
                  <TableCell className="pr-4">
                    <div className="flex flex-wrap gap-1">
                      {isSuspended(u) ? <Pill tone="danger">정지 · {formatDay(u.suspendedUntil)}까지</Pill> : <Pill tone="success">정상</Pill>}
                      {u.deletionRequestedAt && <Pill tone="danger">탈퇴 대기 · {formatDay(u.deletionRequestedAt)} 신청</Pill>}
                      {u.adultVerified && <Pill tone="info">성인</Pill>}
                    </div>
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

import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AnalyticsTabs, deviceLabel, placeLabel, sourceLabel } from "@/components/admin/analytics/parts";
import { formatDateTime, num } from "@/components/admin/format";
import { AdminHeader, AdminSkeleton, adminHref, EmptyState, FilterChips, Pager, Pill, SearchBox, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { param, parsePage, pick } from "@/lib/queries/admin";
import { analyticsVisitors, VISITOR_FILTERS, type VisitorFilter } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "방문자" };

const FILTER_LABEL: Record<VisitorFilter, string> = { all: "전체", member: "회원과 이어짐", guest: "비회원" };

export default function AdminVisitorsPage(props: PageProps<"/admin/analytics/visitors">) {
  return (
    <>
      <AdminHeader
        title="방문자"
        description="방문 분석을 끄지 않은 방문자(브라우저 단위, 2026-12-11 전에는 쿠키 '모두 허용'을 고른 방문자)를 마지막 방문 순으로 보여 줘요. 같은 사람이라도 기기·브라우저가 다르면 따로 세요."
      />
      <AnalyticsTabs active="/admin/analytics/visitors" />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <Visitors searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Visitors({ searchParams }: { searchParams: PageProps<"/admin/analytics/visitors">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const filter = pick(sp.filter, VISITOR_FILTERS, "all");
  const q = param(sp.q);
  const userId = param(sp.user);
  const page = parsePage(sp.page);
  const data = await analyticsVisitors({ filter, q, userId, page });
  const href = (p: Record<string, string | number | null>) => adminHref("/admin/analytics/visitors", { filter, q, user: userId, ...p });

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterChips items={VISITOR_FILTERS.map((f) => ({ label: FILTER_LABEL[f], href: href({ filter: f === "all" ? null : f, page: null }), active: f === filter }))} />
        <SearchBox action="/admin/analytics/visitors" q={q} placeholder="회원 이름·이메일, 방문자 ID" hidden={{ filter: filter === "all" ? "" : filter, user: userId }} />
      </div>
      {userId && (
        <p className="text-sm text-muted-foreground">
          회원 한 명과 이어진 방문자만 보고 있어요.{" "}
          <Link href={href({ user: null, page: null })} className="text-primary hover:underline">
            전체 보기
          </Link>
        </p>
      )}

      {data.items.length === 0 ? (
        <EmptyState>{q || userId ? "조건에 맞는 방문자가 없어요." : "아직 구분한 방문자가 없어요."}</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">방문자</TableHead>
                <TableHead>첫 유입</TableHead>
                <TableHead>기기</TableHead>
                <TableHead>지역</TableHead>
                <TableHead className="text-right">세션</TableHead>
                <TableHead className="text-right">페이지</TableHead>
                <TableHead>첫 방문</TableHead>
                <TableHead className="pr-4">마지막 방문</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((v) => (
                <TableRow key={v.visitorId}>
                  <TableCell className="px-4">
                    <Link href={`/admin/analytics/visitors/${v.visitorId}`} className="flex flex-col gap-0.5 hover:underline">
                      {v.userId ? (
                        <span className="flex items-center gap-1.5 font-medium">
                          {v.userName}
                          <Pill tone="primary">회원</Pill>
                        </span>
                      ) : (
                        <span className="font-medium text-muted-foreground">비회원</span>
                      )}
                      <code className="text-[11px] text-muted-foreground">{v.userEmail ?? v.visitorId.slice(0, 10)}</code>
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-48">
                    <div className="flex flex-col">
                      <span className="truncate">{sourceLabel(v)}</span>
                      <code className="truncate text-[11px] text-muted-foreground">{v.landingPath}</code>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{deviceLabel(v.device)}</span>
                      <span className="text-[11px] text-muted-foreground">{[v.browser, v.os].filter(Boolean).join(" · ") || "-"}</span>
                    </div>
                  </TableCell>
                  <TableCell>{placeLabel(v)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(v.sessions)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(v.pageviews)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(v.firstSeen)}</TableCell>
                  <TableCell className="pr-4 whitespace-nowrap text-xs">{formatDateTime(v.lastSeen)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={data.page} hasNext={data.hasNext} href={(p) => href({ page: p })} />
    </>
  );
}

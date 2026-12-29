import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminLink as Link } from "@/components/admin/navigation";
import { AnalyticsTabs, PERIOD_LABEL } from "@/components/admin/analytics/parts";
import { HeatmapViewer } from "@/components/admin/analytics/heatmap-viewer";
import { num, percent } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isUntrackedPath, sanitizePath } from "@/lib/analytics/shared";
import { param, pick } from "@/lib/queries/admin";
import { ANALYTICS_PERIODS, analyticsHeatmap, HEATMAP_DEVICES, type HeatmapDevice } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "클릭 히트맵" };

const DEVICE_LABEL: Record<HeatmapDevice, string> = { mobile: "모바일 (767px 이하)", tablet: "태블릿 (768~1023px)", desktop: "PC (1024px 이상)" };

export default function AdminHeatmapPage(props: PageProps<"/admin/analytics/heatmap">) {
  return (
    <>
      <AdminHeader
        title="클릭 히트맵"
        description="방문 분석을 끄지 않은 방문자가 페이지 어디를 눌렀는지 지금 화면 위에 겹쳐 보여 줘요. 클릭할 때의 화면 너비로 기기를 나눠요."
      />
      <AnalyticsTabs active="/admin/analytics/heatmap" />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <Heatmap searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Heatmap({ searchParams }: { searchParams: PageProps<"/admin/analytics/heatmap">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = pick(sp.period, ANALYTICS_PERIODS, "30");
  const device = pick(sp.device, HEATMAP_DEVICES, "mobile");
  const rawPath = param(sp.path, 300);
  const requested = rawPath ? sanitizePath(rawPath) : "";
  const data = await analyticsHeatmap({ period, device, path: requested && !isUntrackedPath(requested) ? requested : "" });
  const href = (p: Record<string, string | null>) => adminHref("/admin/analytics/heatmap", { period, device, path: data.path || null, ...p });

  return (
    <>
      <div className="flex flex-col gap-2">
        <FilterChips items={ANALYTICS_PERIODS.map((p) => ({ label: PERIOD_LABEL[p], href: href({ period: p }), active: p === period }))} />
        <FilterChips items={HEATMAP_DEVICES.map((d) => ({ label: DEVICE_LABEL[d], href: href({ device: d, path: null }), active: d === device }))} />
      </div>

      {data.pages.length === 0 ? (
        <EmptyState>
          {data.from} ~ {data.today}에 이 기기로 남은 클릭이 없어요.
        </EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[16rem_1fr]">
          <AdminSection title="페이지" description="클릭이 많은 순서예요.">
            <ul className="flex max-h-[640px] flex-col gap-0.5 overflow-y-auto rounded-2xl border border-border/70 bg-card p-1.5">
              {data.pages.map((p) => (
                <li key={p.path}>
                  <Link
                    prefetch={false} href={href({ path: p.path })}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-accent",
                      p.path === data.path && "bg-accent text-foreground",
                    )}
                  >
                    <code className="min-w-0 truncate">{p.path}</code>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{num(p.clicks)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </AdminSection>

          <div className="flex min-w-0 flex-col gap-5">
            <AdminSection
              title={<code className="text-base">{data.path}</code>}
              description={`클릭 ${num(data.total)}회 · 같은 기기 구간 구분 방문의 페이지 조회 ${num(data.pageviews)}회 · 조회당 ${data.pageviews ? (data.total / data.pageviews).toFixed(1) : "-"}회${data.total > data.points.length ? ` · 최근 ${num(data.points.length)}개만 그려요` : ""}`}
            >
              <HeatmapViewer key={`${data.path}-${device}`} path={data.path} device={device} points={data.points} />
              <p className="text-xs leading-relaxed text-muted-foreground">
                미리보기는 지금 로그인한 관리자 계정으로 본 화면이에요. 방문자마다 보던 내용(목록·로그인 여부)이 달라 위치가 조금 어긋날 수 있어요. 대화방처럼
                사람마다 다른 주소는 주소별로 따로 모여요.
              </p>
            </AdminSection>

            <AdminSection title="많이 누른 대상" description="버튼·링크는 이름으로, 그 밖은 요소 종류로 묶었어요.">
              {data.targets.length === 0 ? (
                <EmptyState>이 페이지의 클릭이 없어요.</EmptyState>
              ) : (
                <TableFrame>
                  <Table className="min-w-[560px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-4">대상</TableHead>
                        <TableHead>이동 주소</TableHead>
                        <TableHead className="text-right">클릭</TableHead>
                        <TableHead className="text-right">세션</TableHead>
                        <TableHead className="pr-4 text-right">비율</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.targets.map((t) => (
                        <TableRow key={`${t.label}|${t.tag}|${t.href}`}>
                          <TableCell className="max-w-64 truncate px-4">
                            {t.label ? `‘${t.label}’` : <span className="text-muted-foreground">이름 없는 {t.tag || "영역"}</span>}
                          </TableCell>
                          <TableCell className="max-w-48 truncate">
                            <code className="text-xs text-muted-foreground">{t.href || "-"}</code>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{num(t.clicks)}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(t.sessions)}</TableCell>
                          <TableCell className="pr-4 text-right tabular-nums">{percent(t.clicks, data.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableFrame>
              )}
            </AdminSection>
          </div>
        </div>
      )}
    </>
  );
}

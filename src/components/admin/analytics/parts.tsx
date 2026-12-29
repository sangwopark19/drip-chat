import type { ReactNode } from "react";
import Link from "next/link";
import { num } from "@/components/admin/format";
import { EmptyState, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AnalyticsPeriod } from "@/lib/queries/analytics";
import { cn } from "@/lib/utils";

/*
 * 방문 분석 관리자 화면 공용 부품 (서버 컴포넌트).
 */

export const PERIOD_LABEL: Record<AnalyticsPeriod, string> = { "1": "오늘", "7": "최근 7일", "30": "최근 30일", "90": "최근 90일" };

const TABS = [
  { href: "/admin/analytics", label: "개요" },
  { href: "/admin/analytics/weekly", label: "주간 사람 수" },
  { href: "/admin/analytics/readers", label: "독자 전환" },
  { href: "/admin/analytics/ads", label: "광고비·가입" },
  { href: "/admin/analytics/visitors", label: "방문자" },
  { href: "/admin/analytics/heatmap", label: "클릭 히트맵" },
] as const;

export function AnalyticsTabs({ active }: { active: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="방문 분석 화면" className="grid grid-cols-2 gap-1 rounded-xl border border-border/70 bg-card p-1 sm:flex sm:self-start">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === active ? "page" : undefined}
          className={cn(
            "flex h-8 flex-1 items-center justify-center rounded-lg px-3 text-[13px] font-medium whitespace-nowrap transition-colors sm:flex-none",
            tab.href === active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** 3분 12초 / 48초 */
export function duration(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "-";
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}초`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return s ? `${m}분 ${s}초` : `${m}분`;
  const h = Math.floor(m / 60);
  return `${h}시간 ${m % 60}분`;
}

/** 막대 축 눈금: 1·2·5 단위로 올린 깔끔한 최댓값 */
function niceMax(max: number) {
  if (max <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * pow >= max) return step * pow;
  return 10 * pow;
}

const shortDay = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;

/**
 * 하루 단위 세로 막대 (한 계열이라 범례 없이 제목이 이름을 맡는다). 막대에 올리면 날짜·값을 보여 주고, 표로도 볼 수 있다.
 */
export function DailyColumns({ title, unit, data }: { title: string; unit: string; data: { day: string; value: number }[] }) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const peak = data.reduce((best, d) => (d.value > best.value ? d : best), data[0] ?? { day: "", value: 0 });
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.max(1, Math.ceil(data.length / 7));

  return (
    <figure className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{title}</span>
        {peak.value > 0 && (
          <span className="text-xs text-muted-foreground">
            최고 {shortDay(peak.day)} {num(peak.value)}
            {unit}
          </span>
        )}
      </figcaption>
      <div className="flex gap-2">
        {/* y축 눈금 */}
        <div className="relative h-36 w-9 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / max) * 100}%` }}>
              {t >= 10_000 ? `${Math.round(t / 1000)}K` : num(Math.round(t))}
            </span>
          ))}
        </div>
        <div className="relative h-36 min-w-0 flex-1">
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 h-px bg-border/60" style={{ top: `${(1 - t / max) * 100}%` }} aria-hidden />
          ))}
          <ul className="absolute inset-0 flex items-end gap-[2px]" aria-label={`${title} (하루 단위)`}>
            {data.map((d) => (
              <li key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end justify-center" tabIndex={0}>
                <span
                  className="block w-full max-w-6 rounded-t-[4px] bg-primary/85 transition-colors group-hover:bg-primary group-focus-visible:bg-primary"
                  style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 2 : 0 }}
                />
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1 text-[11px] whitespace-nowrap text-popover-foreground shadow-lg group-hover:block group-focus-visible:block">
                  {d.day} · {num(d.value)}
                  {unit}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="ml-11 flex gap-[2px] text-[10px] tabular-nums text-muted-foreground" aria-hidden>
        {data.map((d, i) => (
          <span key={d.day} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
            {i % labelEvery === 0 || i === data.length - 1 ? shortDay(d.day) : ""}
          </span>
        ))}
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">표로 보기</summary>
        <div className="mt-2 max-h-56 overflow-y-auto">
          <table className="w-full tabular-nums">
            <tbody>
              {[...data].reverse().map((d) => (
                <tr key={d.day} className="border-t border-border/50">
                  <td className="py-1">{d.day}</td>
                  <td className="py-1 text-right text-foreground">
                    {num(d.value)}
                    {unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** 항목별 비중 표. 값 옆에 전체 대비 비율 막대를 붙인다. */
export function ShareTable({
  title,
  rows,
  empty = "아직 기록이 없어요.",
  columns,
  precision = 0,
}: {
  precision?: number;
  title: string;
  rows: { key: string; label: ReactNode; value: number; extra?: ReactNode[] }[];
  empty?: string;
  columns: { value: string; extra?: string[] };
}) {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">항목</TableHead>
                <TableHead className="text-right">{columns.value}</TableHead>
                {columns.extra?.map((c) => (
                  <TableHead key={c} className="text-right">
                    {c}
                  </TableHead>
                ))}
                <TableHead className="w-24 pr-4">비율</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key}>
                  <TableCell className="max-w-[9rem] truncate px-4 sm:max-w-[13rem]">{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.value)}</TableCell>
                  {r.extra?.map((cell, i) => (
                    <TableCell key={i} className="text-right tabular-nums">
                      {cell}
                    </TableCell>
                  ))}
                  <TableCell className="pr-4">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/80" style={{ width: `${total ? (r.value / total) * 100 : 0}%` }} />
                      </div>
                      <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        {total ? `${((r.value / total) * 100).toFixed(precision)}%` : "-"}
                      </span>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}
    </div>
  );
}

const DEVICE_LABEL: Record<string, string> = { mobile: "모바일", tablet: "태블릿", desktop: "PC" };
export const deviceLabel = (d: string) => DEVICE_LABEL[d] ?? d;

/** Vercel 위치 헤더의 시·도 코드(ISO 3166-2:KR) → 이름 */
const KR_REGIONS: Record<string, string> = {
  "11": "서울",
  "26": "부산",
  "27": "대구",
  "28": "인천",
  "29": "광주",
  "30": "대전",
  "31": "울산",
  "50": "세종",
  "41": "경기",
  "42": "강원",
  "51": "강원",
  "43": "충북",
  "44": "충남",
  "45": "전북",
  "52": "전북",
  "46": "전남",
  "47": "경북",
  "48": "경남",
  "49": "제주",
};

export const krRegionLabel = (code: string) => KR_REGIONS[code] ?? code;

/** 국내는 시·도와 시, 국외는 국가 코드와 시 */
export function placeLabel(s: { country: string; region: string; city: string }) {
  if (!s.country) return "-";
  if (s.country !== "KR") return [s.country, s.city].filter(Boolean).join(" ");
  return [s.region && krRegionLabel(s.region), s.city].filter(Boolean).join(" ") || "국내";
}

/** 유입 한 줄: UTM이 있으면 캠페인, 없으면 참조 사이트, 둘 다 없으면 직접 방문 */
export function sourceLabel(s: { referrerHost: string; utmSource: string; utmCampaign?: string; utmMedium?: string }) {
  if (s.utmSource || s.utmCampaign) return [s.utmSource, s.utmMedium, s.utmCampaign].filter(Boolean).join(" / ");
  return s.referrerHost || "직접 방문";
}

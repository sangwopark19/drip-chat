import { CARD } from "@/components/home/home-sections";
import { cn } from "@/lib/utils";

export type DailyPoint = { day: string; value: number };

function shortDay(day: string) {
  const [, m, d] = day.split("-");
  return `${Number(m)}.${Number(d)}`;
}

/**
 * 일별 막대 차트 (CSS만 사용). 한 계열이라 범례 없이 제목이 계열 이름을 대신한다.
 * 막대에 마우스를 올리면 날짜와 값이 보이고, 표로도 볼 수 있다.
 */
export function DailyBarChart({
  title,
  unit,
  points,
  total,
  totalLabel = "30일 합계",
  className,
}: {
  title: string;
  unit: string;
  points: DailyPoint[];
  total: number;
  totalLabel?: string;
  className?: string;
}) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const peak = points.reduce<DailyPoint | null>((best, p) => (p.value > 0 && (!best || p.value > best.value) ? p : best), null);
  return (
    <section className={cn("flex min-w-0 flex-col gap-3 rounded-2xl p-4 sm:p-6", CARD, className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-base font-bold tracking-tight">{title}</h2>
        <p className="shrink-0 text-xs text-muted-foreground">
          {totalLabel} <b className="font-serif text-sm tabular-nums text-foreground">{total.toLocaleString()}</b>
          {unit}
        </p>
      </div>
      {max === 0 ? (
        <p className="flex h-32 items-center justify-center rounded-2xl bg-muted/40 text-xs text-muted-foreground">
          최근 30일 동안 기록이 없어요
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="relative h-32 border-b border-border/70 lg:h-40" role="img" aria-label={`${title}: 최대 ${max.toLocaleString()}${unit}`}>
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-border/50" aria-hidden />
            <span className="absolute -top-2 right-0 bg-card pl-1 text-[10px] tabular-nums text-muted-foreground" aria-hidden>
              {max.toLocaleString()}
            </span>
            <ul className="absolute inset-0 flex items-end gap-[2px] pr-6">
              {points.map((p) => {
                const height = p.value > 0 ? Math.max((p.value / max) * 100, 3) : 0;
                return (
                  <li key={p.day} className="group relative flex h-full flex-1 items-end" title={`${p.day} · ${p.value.toLocaleString()}${unit}`}>
                    <span
                      className="w-full rounded-t-[4px] bg-primary/80 transition-colors group-hover:bg-primary"
                      style={{ height: `${height}%` }}
                    />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-1.5 py-0.5 text-[10px] text-popover-foreground shadow-sm group-hover:block">
                      {shortDay(p.day)} · <b className="tabular-nums">{p.value.toLocaleString()}</b>
                      {unit}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="flex justify-between pr-6 text-[10px] tabular-nums text-muted-foreground" aria-hidden>
            <span>{shortDay(points[0].day)}</span>
            <span>{shortDay(points[Math.floor(points.length / 2)].day)}</span>
            <span>{shortDay(points[points.length - 1].day)}</span>
          </div>
          {peak && (
            <p className="text-xs text-muted-foreground">
              가장 많았던 날 {shortDay(peak.day)} · {peak.value.toLocaleString()}
              {unit}
            </p>
          )}
        </div>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">표로 보기</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">날짜</th>
              <th className="py-1 text-right font-medium">{title}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {[...points].reverse().map((p) => (
              <tr key={p.day} className="border-t border-border/50">
                <td className="py-1">{p.day}</td>
                <td className="py-1 text-right">
                  {p.value.toLocaleString()}
                  {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

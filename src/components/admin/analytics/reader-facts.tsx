import { num } from "@/components/admin/format";

export const ratio = (a: number, b: number) => b ? `${num(a)} / ${num(b)}` : "관찰 전";
export const perHundred = (a: number, b: number) => b ? `${(a * 100 / b).toFixed(2)}명` : "—";
export const ms = (t: number | null) => t === null ? "—" : `${(t / 1000).toFixed(1)}초`;
export const money = (won: number) => `${num(won)}원`;
export const cost = (usd: number) => `$${usd.toFixed(4)}`;

export function Facts({ items }: { items: [string, number | string][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 border-b border-border/50 pb-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="shrink-0 font-medium tabular-nums">{typeof value === "number" ? num(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}

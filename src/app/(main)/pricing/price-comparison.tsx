"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { repliesLeft } from "@/lib/charge-quote";
import { trackEvent } from "@/lib/analytics/track";
import { FREE_DAILY_LIMIT, POINT_NAME } from "@/lib/config";

const n = (value: number) => value.toLocaleString("ko-KR");

export function PriceComparison({ products, models, signup, registered, expires }: {
  products: { price: number; amount: number; bonus: number; step: number; gift: number | null }[];
  models: { id: string; name: string; cost: number; isDefault: boolean }[];
  signup: number;
  registered: boolean;
  expires?: number;
}) {
  const [index, setIndex] = useState(0);
  const selected = products[index] ?? products[0];
  const [coupon, setCoupon] = useState(registered);
  const router = useRouter();
  useEffect(() => {
    if (!expires) return;
    const refresh = () => { if (Date.now() >= expires) router.refresh(); };
    const timer = setTimeout(refresh, Math.max(0, Math.min(2_147_483_647, expires - Date.now() + 50)));
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [expires, router]);
  const bonus = coupon && selected.gift !== null ? selected.gift : selected.bonus + selected.step;
  const total = selected.amount + bonus;
  const base = models.find(m => m.isDefault) ?? models[0];
  return (
    <div className="flex flex-col gap-3 rounded-card border bg-card p-4 tabular-nums">
      <div className="flex flex-wrap gap-x-2" aria-label="웹 충전 금액" role="group">
        {products.map((p, i) => (
          <Chip key={p.price} selected={selected === p} onClick={() => { setIndex(i); trackEvent("price_compare", { price: p.price }); }}>{n(p.price)}원</Chip>
        ))}
      </div>
      {selected.gift !== null && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input className="size-5 accent-primary" type="checkbox" checked={coupon} onChange={e => setCoupon(e.target.checked)} />
          {registered ? "받아 둔 2배 쿠폰을 쓴 경우로 계산" : "2배 쿠폰을 쓴 경우로 계산"}
        </label>
      )}
      <div aria-live="polite" className="break-keep">
        <p className="text-display">{base?.cost ? `약 ${n(repliesLeft(total, base.cost) ?? 0)}회 대화` : `${n(total)}${POINT_NAME}`}</p>
        <p className="text-sub text-muted-foreground">
          총 {n(total)}{POINT_NAME}
          {bonus > 0 && `(충전 ${n(selected.amount)}${coupon && selected.gift !== null ? ` + 쿠폰 ${n(bonus)}` : ` + 상품 보너스 ${n(selected.bonus)}${selected.step ? " + 누적 " + n(selected.step) : ""}`})`}
          {base && ` · ${base.name} 기본 길이 기준`}
        </p>
      </div>
      {!models.length && <p>현재 사용할 수 있는 대화 모델이 없어요.</p>}
      {models.length > 1 && (
        <details className="group -mb-2 border-t">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
            다른 모델이면 몇 번
            <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <table className="mb-2 w-full text-right text-sub sm:text-sm">
            <caption className="sr-only">기본 길이로 대화할 수 있는 횟수</caption>
            <thead className="border-y text-label text-muted-foreground">
              <tr className="[&>th]:px-1.5 [&>th]:py-2">
                <th className="text-left">모델</th><th>1회 값</th>{signup > 0 && <th>가입분만</th>}<th>{n(selected.price)}원 충전 시</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {models.map(m => (
                <tr key={m.id} className="[&>*]:px-1.5 [&>*]:py-3">
                  <th scope="row" className="max-w-28 break-words text-left font-medium">{m.name}{m.isDefault && <span className="ml-1 inline-block text-label text-muted-foreground">기본</span>}</th>
                  <td>{n(m.cost)}<span className="hidden sm:inline"> {POINT_NAME}</span></td>
                  {signup > 0 && <td className="text-muted-foreground">{m.cost ? `${n(repliesLeft(signup, m.cost) ?? 0)}회` : "무료"}</td>}
                  <td className="font-bold">{m.cost ? `${n(repliesLeft(total, m.cost) ?? 0)}회` : `하루 ${FREE_DAILY_LIMIT}회`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}

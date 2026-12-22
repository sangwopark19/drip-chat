"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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
  return (
    <section className="space-y-4 tabular-nums">
      <div className="flex flex-wrap gap-2" aria-label="웹 충전 금액" role="group">
        {products.map((p, i) => (
          <button key={p.price} type="button" aria-pressed={selected === p}
            className="min-h-11 flex-1 basis-[28%] rounded-xl sm:basis-0 border px-2 py-2 font-semibold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => { setIndex(i); trackEvent("price_compare", { price: p.price }); }}>
            {n(p.price)}원
          </button>
        ))}
      </div>
      {registered ? <p className="font-semibold text-primary">등록한 충전 쿠폰 적용 중</p> : selected.gift !== null && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2">
          <input className="size-4 accent-primary" type="checkbox" checked={coupon} onChange={e => setCoupon(e.target.checked)} />
          2배 쿠폰을 적용한 경우로 계산
        </label>
      )}
      <p aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-1">
        <strong className="text-xl">총 {n(total)}{POINT_NAME}</strong>
        <span className="text-muted-foreground">
          충전 {n(selected.amount)}
          {coupon && selected.gift !== null ? ` + 쿠폰 ${n(bonus)}` : ` + 상품 보너스 ${n(selected.bonus)}${selected.step ? " + 누적 " + n(selected.step) : ""}`}
        </span>
      </p>
      <table className="w-full text-right text-[13px] sm:text-sm">
        <caption className="sr-only">기본 길이로 대화할 수 있는 횟수</caption>
        <thead className="border-y bg-muted/60 text-xs text-muted-foreground">
          <tr className="[&>th]:px-1.5 [&>th]:py-2">
            <th className="text-left">모델</th><th>1회 값</th>{signup > 0 && <th>가입분만</th>}<th>{n(selected.price)}원 충전 시</th>
          </tr>
        </thead>
        <tbody className="divide-y border-b">
          {models.map(m => (
            <tr key={m.id} className="[&>*]:px-1.5 [&>*]:py-3">
              <th scope="row" className="max-w-28 break-words text-left font-medium">{m.name}{m.isDefault && <span className="ml-1 inline-block text-xs text-primary">기본</span>}</th>
              <td>{n(m.cost)}<span className="hidden sm:inline"> {POINT_NAME}</span></td>
              {signup > 0 && <td className="text-muted-foreground">{m.cost ? `${n(repliesLeft(signup, m.cost) ?? 0)}회` : "무료"}</td>}
              <td className="font-bold text-primary">{m.cost ? `${n(repliesLeft(total, m.cost) ?? 0)}회` : `하루 ${FREE_DAILY_LIMIT}회`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!models.length && <p>현재 사용할 수 있는 대화 모델이 없어요.</p>}
    </section>
  );
}

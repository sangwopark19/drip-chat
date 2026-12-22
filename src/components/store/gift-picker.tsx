"use client";

import { useId } from "react";
import { CircleAlert, Circle, CircleCheckBig } from "lucide-react";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { GiftChoice } from "./charge-preview";
import { GiftAmount, GiftTermList, GiftTicket } from "./gift-ticket";

const Mark = ({ on }: { on: boolean }) => on
  ? <CircleCheckBig aria-hidden className="size-4 shrink-0" /> : <Circle aria-hidden className="size-4 shrink-0 opacity-60" />;

/**
 * 결제 확인 창에서 2배 혜택을 이번 결제에 쓸지 고른다. 한 번뿐인 쿠폰이라 어느 쪽도 미리 골라 두지 않는다.
 * value: null이면 아직 고르지 않음
 */
export function GiftPicker({ gift, value, onChange, disabled }: {
  gift: GiftChoice;
  value: boolean | null;
  onChange: (use: boolean) => void;
  disabled?: boolean;
}) {
  const name = useId();
  const { use, keep } = gift;
  if (gift.auto) return (
    <GiftTicket theme={gift.theme} state="applied" title={gift.title}>
      <GiftAmount base={gift.base} total={use.total} extra={use.extra} count={use.count} size="lg" />
      <GiftTermList terms={gift.terms} />
      <p className="text-xs break-keep">{gift.useNote}</p>
    </GiftTicket>
  );
  const option = (picked: boolean) => (
    <input type="radio" name={name} checked={value === picked} disabled={disabled} onChange={() => onChange(picked)}
      aria-describedby={`${name}-terms`} className="peer sr-only" />
  );
  const ring = "block cursor-pointer rounded-2xl outline-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-primary peer-disabled:cursor-default peer-disabled:opacity-60";
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{gift.title}, 이번에 쓸까요?</legend>
      <div>
        <label className="block">
          {option(true)}
          <div className={ring}>
            <GiftTicket theme={gift.theme} state={value === true ? "applied" : "held"} title={gift.title}
              status={value === true ? undefined : "쓸 수 있음"}>
              <span className="flex items-center gap-1.5 text-sm font-bold"><Mark on={value === true} />이번 결제에 쓰기</span>
              <GiftAmount base={gift.base} total={use.total} extra={use.extra} count={use.count} size="lg" />
            </GiftTicket>
          </div>
        </label>
      </div>
      <div>
        <label className="block">
          {option(false)}
          <div className={ring}>
            <span className={cn("flex flex-col gap-0.5 rounded-2xl border-2 px-3.5 py-3 text-sm tabular-nums",
              value === false ? "border-foreground bg-muted/60" : "border-dashed border-border")}>
              <span className="flex flex-wrap items-center justify-between gap-x-2">
                <span className="flex items-center gap-1.5 font-bold"><Mark on={value === false} />아껴두기</span>
                <span><b className="text-base">{keep.total.toLocaleString("ko-KR")}</b>{POINT_NAME}{keep.count && <span className="text-[13px] text-muted-foreground"> · 대화 {keep.count}</span>}</span>
              </span>
              <span className="text-xs break-keep text-muted-foreground">
                {keep.extra > 0 && `상품 보너스 ${keep.extra.toLocaleString("ko-KR")} 포함. `}쿠폰은 그대로 남아 {keep.until ? `${keep.until} ` : ""}다른 결제에 쓸 수 있어요.
              </span>
            </span>
          </div>
        </label>
      </div>
      {value === true && gift.warning && (
        <p role="status" className="flex items-start gap-1.5 rounded-xl bg-amber-500/12 px-3 py-2 text-[13px] font-medium break-keep text-amber-900 dark:text-amber-200">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{gift.warning}
        </p>
      )}
      <div id={`${name}-terms`} className="flex flex-col gap-0.5 text-muted-foreground">
        <GiftTermList terms={gift.terms} />
        <p className="text-xs break-keep">{gift.useNote}</p>
      </div>
    </fieldset>
  );
}

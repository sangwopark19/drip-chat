"use client";

import { useState } from "react";
import { num } from "@/components/admin/format";
import { Input } from "@/components/ui/input";
import { starsToWon } from "@/lib/payouts";

type Props = {
  net: number;
  usd: number;
  usdKrw: number;
  makerStars: number;
  fanStars: number;
  unpriced: number;
  unsettled: number;
};

export function ReaderMargin({ net, usd, usdKrw, makerStars, fanStars, unpriced, unsettled }: Props) {
  const [media, setMedia] = useState("");
  const [other, setOther] = useState("");
  const parse = (value: string) => /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value.trim()) ? Number(value.replaceAll(",", "")) : NaN;
  const known = Math.round(usd * usdKrw) + starsToWon(Math.round(makerStars)) + starsToWon(fanStars);
  const remainder = net - known - parse(media) - parse(other);
  return (
    <div className="space-y-3 text-sm">
      <p>신규 회원의 충전 순액 {num(net)}원에서 대화 원가와 제작자 보상 추정액 {num(known)}원을 빼면 {num(net - known)}원이에요.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>매체비·제작비 등 유입 비용(원)
          <Input className="mt-1" inputMode="numeric" placeholder="비용이 없으면 0" value={media} onChange={e => setMedia(e.target.value)}
            aria-invalid={!!media && !Number.isSafeInteger(parse(media))} />
        </label>
        <label>체험·결제 수수료·미정산 등 추가 비용(원)
          <Input className="mt-1" inputMode="numeric" placeholder="비용이 없으면 0" value={other} onChange={e => setOther(e.target.value)}
            aria-invalid={!!other && !Number.isSafeInteger(parse(other))} />
        </label>
      </div>
      <p aria-live="polite" className="font-semibold tabular-nums">
        {Number.isSafeInteger(remainder) ? `입력 비용까지 뺀 잔액 ${num(remainder)}원` : "두 항목에 원 단위 숫자를 입력하세요. 입력값은 저장하지 않아요."}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        적용 환율은 1달러당 {num(usdKrw)}원이에요. 미정산 사용 {num(unsettled)}크라운과 단가 누락 {num(unpriced)}건은 자동 차감에서 빠져요.
        체험 원가는 전체 방문 기준이므로 이 가입 집단에 해당하는 비용만 입력하세요. 미사용 충전액, 이후 환불과 추가 이용 원가가 남아 있어 확정 손익으로 볼 수 없어요.
      </p>
    </div>
  );
}

"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPayout } from "@/lib/actions/earnings";
import { STAR_NAME, STAR_WON } from "@/lib/config";
import { payoutWithholding } from "@/lib/payouts";

/** 알림·인증에서 돌아올 때는 Next가 해시 위치를 찾은 뒤에 정산 섹션이 도착할 수 있다. */
export function PayoutAnchor() {
  useEffect(() => {
    if (window.location.hash !== "#payout") return;
    const frame = requestAnimationFrame(() => document.getElementById("payout")?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, []);
  return null;
}

/** 정산 신청: 신청 즉시 스타가 차감되고, 반려되면 운영자가 돌려준다. minimum은 최소 신청액(PAYOUT_MIN_STARS), payDay는 지급 예정일 */
export function PayoutForm({
  stars,
  eligible,
  hasPending,
  minimum,
  payDay,
}: {
  stars: number;
  eligible: boolean;
  hasPending: boolean;
  minimum: number;
  payDay: string;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const value = Number(amount);
  const valid = Number.isInteger(value) && value >= minimum && value <= stars;
  const tax = valid ? payoutWithholding(value) : null;
  const blocked = !eligible
    ? "제작자 등급(루키 이상)을 받으면 정산을 신청할 수 있어요."
    : hasPending
      ? "처리 중인 정산 신청이 있어요. 처리가 끝나면 다시 신청할 수 있어요."
      : stars < minimum
        ? `${minimum.toLocaleString()}${STAR_NAME}부터 정산을 신청할 수 있어요.`
        : null;

  const submit = () =>
    startTransition(async () => {
      const res = await requestPayout({ stars: value, note: note.trim() });
      setConfirmOpen(false);
      if (!res.ok) return void toast.error(res.error);
      setAmount("");
      setNote("");
      toast.success("정산 신청을 접수했어요. 운영팀이 확인 후 등록한 이메일로 안내해 드릴게요.");
    });

  if (blocked) return <p className="rounded-xl bg-muted/50 p-4 text-sub text-muted-foreground">{blocked}</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="payout-amount">신청 {STAR_NAME}</Label>
        <div className="flex gap-2">
          <Input
            id="payout-amount"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, "").slice(0, 9))}
            placeholder={`${minimum.toLocaleString()} 이상`}
            aria-invalid={Boolean(amount) && !valid}
            className="h-11"
          />
          <Button type="button" variant="outline" size="lg" onClick={() => setAmount(String(stars))}>
            전액
          </Button>
        </div>
        {amount && !valid && (
          <p className="text-label text-destructive">
            {minimum.toLocaleString()} ~ {stars.toLocaleString()} 사이로 입력해 주세요
          </p>
        )}
        {tax && (
          <p className="text-label text-muted-foreground tabular-nums">
            정산액 {tax.gross.toLocaleString()}원(1{STAR_NAME} = {STAR_WON}원) · 원천징수 {tax.total.toLocaleString()}원(사업소득 3.3%
            {tax.total === 0 ? ", 소액이라 면제" : ""}) · 실지급 {tax.net.toLocaleString()}원 · 지급 예정일 {payDay}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="payout-note">메모 (선택)</Label>
        <Input id="payout-note" value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} placeholder="운영팀에 전할 말이 있으면 적어 주세요" className="h-11" />
        <p className="text-label text-muted-foreground">계좌번호 등 금융 정보는 여기에 적지 마세요. 운영팀이 이메일로 따로 안내해요.</p>
      </div>
      {/* 로즈로 채운 단추는 지갑의 「현금 정산」 하나다. 여기는 테두리로 둔다 */}
      <Button variant="outline" size="lg" className="self-start" disabled={!valid || pending} onClick={() => setConfirmOpen(true)}>
        {pending && <Loader2 className="animate-spin" />}
        정산 신청
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`${valid ? value.toLocaleString() : "-"}${STAR_NAME} 정산을 신청할까요?`}
        description={`신청하면 ${STAR_NAME}이 바로 차감되고 ${payDay}에 정산액 ${tax ? tax.gross.toLocaleString() : "-"}원(1${STAR_NAME} = ${STAR_WON}원)에서 원천징수(3.3%)를 뺀 ${tax ? tax.net.toLocaleString() : "-"}원을 지급해요. 반려되면 차감된 ${STAR_NAME}을 돌려드려요.`}
        confirmLabel="신청"
        onConfirm={submit}
      />
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cancelRefund, previewRefund, requestRefund } from "@/lib/actions/refund-requests";
import { POINT_NAME } from "@/lib/config";
import { EXPIRED_REFUND_RATE, quoteRefund, REFUND_DUE_BUSINESS_DAYS, REFUND_FEE_MIN, REFUND_FEE_RATE } from "@/lib/refund-policy";
import type { RefundPreview } from "@/lib/refund-requests";
import { formatDay, won } from "./format";

const feeRule = `결제 7일 뒤 ${Math.round(REFUND_FEE_RATE * 100)}%, 최소 ${REFUND_FEE_MIN.toLocaleString("ko-KR")}원`;

/**
 * 결제 내역의 환불 신청. 창을 열 때 서버에서 이 결제의 남은 충전 크라운과 조건을 받아 예상 환불 금액을 보여 준다.
 * 신청은 기록만 남고, 담당자가 확인한 뒤 결제한 수단으로 환불한다. contactEmail: 앱에서 받지 않는 환불 사유를 안내할 문의 주소.
 */
export function RefundRequestButton({ orderId, contactEmail, again }: { orderId: string; contactEmail: string | null; again?: boolean }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<RefundPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [loading, startLoading] = useTransition();
  const [sending, startSending] = useTransition();

  function load() {
    setOpen(true);
    setPreview(null);
    setError(null);
    startLoading(async () => {
      const result = await previewRefund(orderId);
      if (!result.ok) return setError(result.error);
      setPreview(result.data);
      setQuantity(String(result.data.terms.crownsLeft));
    });
  }

  const terms = preview?.terms;
  const quote = terms ? quoteRefund(terms, "withdrawal", Number(quantity)) : null;
  const charge = terms?.kind === "charge";
  const mail = contactEmail ? `이메일(${contactEmail})` : "이메일";

  function submit() {
    if (!preview || !quote || typeof quote === "string") return;
    startSending(async () => {
      const result = await requestRefund({ orderId, crowns: charge ? quote.crowns : 0, expectedAmount: quote.amount, reason });
      if (!result.ok) {
        toast.error(result.error);
        // 잔액이 바뀌었을 수 있으니 조건을 다시 받는다.
        return load();
      }
      toast.success(`환불 신청을 접수했어요. ${result.data.due}까지 처리해 드려요.`);
      setOpen(false);
      setReason("");
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={load}>
        {again ? "다시 신청" : "환불 신청"}
      </Button>
      <Dialog open={open} onOpenChange={(v) => !sending && setOpen(v)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>환불 신청</DialogTitle>
            <DialogDescription>
              {preview
                ? `${preview.orderName} · 결제 ${won(preview.amount)}${preview.paidAt ? ` · ${formatDay(preview.paidAt)}` : ""}`
                : "이 결제의 남은 충전분을 확인하고 있어요."}
            </DialogDescription>
          </DialogHeader>

          {loading && !preview && (
            <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> 환불할 수 있는 금액을 계산하고 있어요.
            </p>
          )}
          {error && <p className="rounded-lg bg-muted p-3 text-sm">{error}</p>}

          {terms && quote && (
            <div className="flex flex-col gap-4">
              {charge && !terms.blocked && terms.crownsLeft > 0 && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="refund-request-quantity">환불할 충전 {POINT_NAME}</Label>
                  <Input
                    id="refund-request-quantity"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={terms.crownsLeft}
                    step={1}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    이 결제로 충전한 {terms.originalCrowns.toLocaleString("ko-KR")}개 중 {terms.crownsLeft.toLocaleString("ko-KR")}개가 남아 있어요.
                  </p>
                </div>
              )}

              {typeof quote === "string" ? (
                <div className="flex flex-col gap-1.5 rounded-lg bg-muted p-3 text-sm" role="status">
                  <p>{quote}</p>
                  {!terms.blocked && terms.expiredLeft > 0 && (
                    <p className="text-xs text-muted-foreground">
                      유효기간이 지난 충전 {POINT_NAME} {terms.expiredLeft.toLocaleString("ko-KR")}개는 {mail}로 신청하면 남은 금액의{" "}
                      {Math.round(EXPIRED_REFUND_RATE * 100)}%를 환불해 드려요.
                    </p>
                  )}
                  {!terms.blocked && (
                    <p className="text-xs text-muted-foreground">
                      결제 오류나 미성년자 결제 취소처럼 다른 사유로 환불받으려면 {mail}로 신청해 주세요.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1 rounded-lg bg-muted p-3" aria-live="polite">
                    <p className="flex items-baseline justify-between gap-3">
                      <span className="text-sm">예상 환불 금액</span>
                      <strong className="text-lg tabular-nums">{won(quote.amount)}</strong>
                    </p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      환불 대상 {won(quote.amount + quote.fee)} · {quote.fee > 0 ? `수수료 ${won(quote.fee)} (${feeRule})` : "수수료 없음"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {charge
                        ? `환불되면 충전 ${POINT_NAME} ${quote.crowns.toLocaleString("ko-KR")}개${
                            quote.bonus > 0 ? `와 이 결제로 받은 보너스 중 남은 ${quote.bonus.toLocaleString("ko-KR")}개` : ""
                          }를 회수해요.`
                        : "환불되면 이 이용권은 바로 끝나요."}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="refund-request-reason">
                      환불 사유 <span className="text-xs font-normal text-muted-foreground">(선택)</span>
                    </Label>
                    <Textarea
                      id="refund-request-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={200}
                      rows={2}
                      className="resize-none"
                    />
                  </div>
                  <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
                    <li>· 신청을 받은 날부터 {REFUND_DUE_BUSINESS_DAYS}영업일 안에 결제한 수단으로 환불해요. 신청만으로 바로 취소되지는 않아요.</li>
                    {charge && <li>· 환불되기 전에 {POINT_NAME}을 쓰면 환불 금액이 줄어요. 금액은 환불할 때 남은 충전 {POINT_NAME}으로 확정해요.</li>}
                    {terms.kind === "pass" && terms.passStarted && <li>· 이용을 시작한 이용권은 혜택을 쓰지 않았을 때만 환불돼요.</li>}
                    <li>· 결제 오류, 미성년자 결제 취소처럼 수수료 없이 환불받는 사유는 {mail}로 신청해 주세요.</li>
                  </ul>
                </>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={sending}>
              닫기
            </Button>
            <Button type="button" onClick={submit} disabled={sending || loading || !quote || typeof quote === "string"}>
              {sending && <Loader2 className="animate-spin" />}
              환불 신청
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 처리 전인 환불 신청을 거둔다 */
export function CancelRefundRequestButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 px-2 text-xs text-muted-foreground"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await cancelRefund(id);
          if (result.ok) toast.success("환불 신청을 취소했어요.");
          else toast.error(result.error);
        })
      }
    >
      {pending ? "취소 중…" : "신청 취소"}
    </Button>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/admin/action-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { submitAdminRefund, checkAdminRefund, rejectAdminRefundRequest } from "@/lib/actions/admin-refunds";
import { EXPIRED_REFUND_RATE, quoteRefund, type RefundMode, type RefundTerms } from "@/lib/refund-policy";
import { won } from "@/components/store/format";

/** 결제사 원거래 조회 결과. canceled가 null이면 조회가 안 된 것이다(error에 이유) */
type GatewayState = { canceled: number | null; error: string | null } | null;

export function OrderRefundForm({
  orderId,
  terms,
  provider,
  gateway,
  requestedCrowns,
}: {
  orderId: string;
  terms: RefundTerms;
  provider: string;
  gateway: GatewayState;
  /** 회원이 앱에서 환불을 신청한 충전 크라운 수. 있으면 수량을 이 값(남은 수량 이하)으로 채워 둔다 */
  requestedCrowns?: number;
}) {
  const test = provider === "mock" || provider === "firstpay_test" || provider === "toss_test";
  // 쓸 수 있는 충전 크라운은 없고 만료분만 남은 주문은 만료분 환불부터 보여 준다.
  const [mode, setMode] = useState<RefundMode>(terms.expiredLeft > 0 && terms.crownsLeft === 0 ? "expired" : "withdrawal");
  const [quantity, setQuantity] = useState(String(requestedCrowns ? Math.min(requestedCrowns, terms.crownsLeft) : terms.crownsLeft));
  const [expiredQuantity, setExpiredQuantity] = useState(String(terms.expiredLeft));
  const [passConfirmed, setPassConfirmed] = useState(false);
  const [external, setExternal] = useState(false);
  const [manualConfirmed, setManualConfirmed] = useState(false);
  const [open, setOpen] = useState(false);
  const requestId = useRef<string | null>(null);
  const quote = quoteRefund(terms, mode, Number(mode === "expired" ? expiredQuantity : quantity));
  const requiresPassCheck = mode === "withdrawal" && terms.passStarted;
  // 조회가 안 되면 가맹점 관리자에서 먼저 취소한 금액과 대조할 수 없어 직접 확인을 받는다(중복 환불 방지).
  const requiresManualCheck = provider !== "mock" && gateway?.canceled === null;
  if (terms.blocked) return <p className="text-sm text-muted-foreground">{terms.blocked}</p>;

  return (
    <div className="flex max-w-lg flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">환불 기준</legend>
        <RadioGroup value={mode} onValueChange={(v) => setMode(v as RefundMode)} className="flex flex-wrap gap-4">
          <Label>
            <RadioGroupItem value="withdrawal" /> 일반 청약철회
          </Label>
          <Label>
            <RadioGroupItem value="service_error" /> 전액 환불(결제 오류·회사 귀책·미성년자 취소)
          </Label>
          {terms.expiredLeft > 0 && (
            <Label>
              <RadioGroupItem value="expired" /> 유효기간 만료분 환불({Math.round(EXPIRED_REFUND_RATE * 100)}%)
            </Label>
          )}
        </RadioGroup>
      </fieldset>
      {mode === "expired" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="refund-expired-quantity">환불할 만료분 (유효기간이 지난 충전 크라운)</Label>
          <Input
            id="refund-expired-quantity"
            type="number"
            min={1}
            max={terms.expiredLeft}
            step={1}
            value={expiredQuantity}
            onChange={(e) => setExpiredQuantity(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            이 주문의 만료분 {terms.expiredLeft.toLocaleString()}개 중 환불할 수량을 입력하세요. 환불 대상 금액의 {Math.round(EXPIRED_REFUND_RATE * 100)}%를
            돌려주고(최소 수수료 없음), 결제 후 7일 이내 여부와는 관계없어요.
          </p>
        </div>
      )}
      {mode === "withdrawal" && terms.kind === "charge" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="refund-quantity">회수할 충전 크라운</Label>
          <Input
            id="refund-quantity"
            type="number"
            min={1}
            max={terms.crownsLeft}
            step={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            이 주문에 남은 {terms.crownsLeft.toLocaleString()}개 중 환불할 수량을 입력하세요.
            {requestedCrowns !== undefined && ` 회원이 신청한 수량은 ${requestedCrowns.toLocaleString()}개예요.`}
          </p>
        </div>
      )}
      {mode === "withdrawal" && terms.kind === "charge" && !terms.withinWeek && (
        <p className="text-sm text-muted-foreground">결제 후 7일이 지나 환불 대상 금액의 10%(최소 1,000원)를 공제해요.</p>
      )}
      {mode === "service_error" && (
        <p className="text-sm text-muted-foreground">
          사용량·경과일과 관계없이 남은 결제 금액 전액을 환불하고 이 주문의 남은 혜택을 회수해요.
        </p>
      )}
      {requiresPassCheck && (
        <Label>
          <Checkbox checked={passConfirmed} onCheckedChange={(v) => setPassConfirmed(v === true)} />
          이용권 혜택을 사용하지 않았음을 확인했어요.
        </Label>
      )}
      {typeof quote === "string" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {quote}
        </p>
      ) : (
        <div className="flex flex-col gap-1 rounded-lg bg-muted p-3" aria-live="polite">
          <strong>
            {test ? "테스트 취소" : "환불 예정"} {won(quote.amount)}
          </strong>
          <span className="text-sm">
            공제 수수료 {won(quote.fee)} ·{" "}
            {terms.kind === "pass"
              ? "이용권 1건 회수"
              : mode === "expired"
                ? `만료분 ${quote.crowns.toLocaleString()}개 환불 처리, 이 주문의 남은 보너스 ${quote.bonus.toLocaleString()}개 회수`
                : `충전 ${quote.crowns.toLocaleString()}개와 이 주문의 남은 보너스 ${quote.bonus.toLocaleString()}개 회수`}
          </span>
        </div>
      )}
      {provider !== "mock" && gateway?.canceled != null && (
        <p className="text-xs text-muted-foreground">결제사 기록: 지금까지 취소된 금액 {won(gateway.canceled)}</p>
      )}
      {requiresManualCheck && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <p>결제사 원거래를 조회하지 못해 기존 취소 내역과 대조할 수 없어요. ({gateway?.error})</p>
          <Label>
            <Checkbox checked={manualConfirmed} onCheckedChange={(v) => setManualConfirmed(v === true)} />
            가맹점 관리자 화면에서 이 주문의 취소 내역을 직접 확인했어요.
          </Label>
        </div>
      )}
      {provider !== "mock" && (
        <details className="text-sm">
          <summary className="cursor-pointer">결제사 관리자에서 이미 취소한 경우</summary>
          <Label className="mt-2">
            <Checkbox checked={external} onCheckedChange={(v) => setExternal(v === true)} />
            결제사에 기록된 취소 금액을 아른에 반영
          </Label>
        </details>
      )}
      <Button
        className="self-start"
        type="button"
        disabled={typeof quote === "string" || (requiresPassCheck && !passConfirmed) || (requiresManualCheck && !manualConfirmed)}
        onClick={() => setOpen(true)}
      >
        {external ? "기존 취소 반영" : "환불 처리"}
      </Button>
      {typeof quote !== "string" && open && (
        <ReasonDialog
          open={open}
          onOpenChange={setOpen}
          title={external ? "기존 취소를 주문에 반영할까요?" : `${won(quote.amount)}을 ${test ? "테스트 취소" : "환불"}할까요?`}
          description={
            external
              ? "결제사에 기록된 누적 취소액과 대조한 뒤 연결된 재화를 회수해요."
              : test
                ? "테스트 주문의 지급 내역을 회수해요. 실제 청구 금액은 없어요."
                : "원래 결제 수단으로 취소를 요청하고, 위에 표시된 재화를 회수해요."
          }
          note={{ label: "환불 사유", required: true, maxLength: 80 }}
          confirmLabel={external ? "기존 취소 반영" : "환불 확정"}
          destructive
          onConfirm={async (reason) => {
            requestId.current ??= crypto.randomUUID();
            const result = await submitAdminRefund({
              id: requestId.current,
              orderId,
              mode,
              previousAmount: terms.refunded,
              expected: quote,
              reason,
              unusedPassConfirmed: passConfirmed,
              external,
              manualConfirmed,
            });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            if (result.data.status === "completed") toast.success("주문에 환불을 반영했어요.");
            else if (result.data.status === "failed") toast.error(result.data.message);
            else toast.info("결제사 결과 확인이 필요해요.");
            requestId.current = null;
            return true;
          }}
        />
      )}
    </div>
  );
}

/** 회원이 앱에서 낸 환불 신청을 반려한다. 사유는 회원에게 알림으로 간다 */
export function RejectRefundRequestButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        신청 반려
      </Button>
      {open && (
        <ReasonDialog
          open
          onOpenChange={setOpen}
          title="환불 신청을 반려할까요?"
          description="환불하지 않고 신청을 닫아요. 아래 사유가 회원에게 알림으로 전달되고, 회원은 다시 신청할 수 있어요."
          note={{ label: "반려 사유 (회원에게 보여요)", required: true, maxLength: 200 }}
          confirmLabel="반려"
          destructive
          onConfirm={async (reply) => {
            const result = await rejectAdminRefundRequest({ id, reply });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success("환불 신청을 반려하고 회원에게 알렸어요.");
            return true;
          }}
        />
      )}
    </>
  );
}

type Decision = "check" | "release" | "manual_complete" | "manual_release";

const DIALOGS = {
  release: {
    title: "결제사가 취소를 처리하지 않았음을 확인했나요?",
    description: "가맹점 관리자에서 최종 미취소를 확인한 경우에만 보류를 해제하세요. 결제사 누적 취소액을 한 번 더 대조해요.",
    confirmLabel: "미취소 확인 · 보류 해제",
  },
  manual_complete: {
    title: "가맹점 관리자에서 취소 완료를 확인했나요?",
    description: "결제사 조회가 안 돼 관리자 확인으로 환불을 완료해요. 보류한 재화는 회수한 채로 끝나요.",
    confirmLabel: "취소 완료로 처리",
  },
  manual_release: {
    title: "가맹점 관리자에서 미취소를 확인했나요?",
    description: "결제사 조회가 안 돼 관리자 확인으로 보류를 풀어요. 보류한 재화를 사용자에게 돌려줘요.",
    confirmLabel: "미취소 확인 · 보류 해제",
  },
} as const;

/**
 * 결과를 모르는 환불 정리. 결제사 조회가 되면 조회로만 끝내고,
 * 조회가 안 되면(gatewayError) 가맹점 관리자에서 직접 확인한 결과로 끝낸다(메모 필수).
 */
export function PendingRefundControls({ id, gatewayError }: { id: string; gatewayError: string | null }) {
  const [checking, start] = useTransition();
  const [dialog, setDialog] = useState<Exclude<Decision, "check"> | null>(null);
  async function decide(decision: Decision, note = "") {
    const result = await checkAdminRefund({ id, decision, note });
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    if (result.data.status === "pending") toast.info(result.data.message);
    else toast.success(result.data.message);
    return true;
  }
  const manual = dialog === "manual_complete" || dialog === "manual_release";
  return (
    <div className="flex flex-col gap-3">
      {gatewayError && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          결제사 원거래를 조회하지 못했어요({gatewayError}). 가맹점 관리자 화면에서 이 주문의 취소 여부를 직접 확인한 뒤 처리하세요.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {gatewayError ? (
          <>
            <Button disabled={checking} onClick={() => setDialog("manual_complete")}>
              취소 완료 확인(직접)
            </Button>
            <Button variant="outline" disabled={checking} onClick={() => setDialog("manual_release")}>
              미취소 확인(직접) · 보류 해제
            </Button>
          </>
        ) : (
          <>
            <Button
              disabled={checking}
              onClick={() =>
                start(async () => {
                  await decide("check");
                })
              }
            >
              {checking ? "조회 중…" : "결제사 결과 확인"}
            </Button>
            <Button variant="outline" disabled={checking} onClick={() => setDialog("release")}>
              미취소 확인 후 보류 해제
            </Button>
          </>
        )}
      </div>
      {dialog && (
        <ReasonDialog
          key={dialog}
          open
          onOpenChange={(v) => !v && setDialog(null)}
          title={DIALOGS[dialog].title}
          description={DIALOGS[dialog].description}
          confirmLabel={DIALOGS[dialog].confirmLabel}
          note={manual ? { label: "가맹점 관리자에서 확인한 내용", required: true, maxLength: 200 } : undefined}
          onConfirm={(note) => decide(dialog, note)}
        />
      )}
    </div>
  );
}

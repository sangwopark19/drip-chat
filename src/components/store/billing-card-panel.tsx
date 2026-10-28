"use client";

import { useState, useTransition } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/creator/confirm-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deleteBillingCard, registerBillingCard } from "@/lib/actions/store";
import { APP_NAME, CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import type { BillingCardSummary } from "@/lib/queries/wallet";
import { AUTO_RECHARGE_INTERVAL_MS, AUTO_RECHARGE_MAX_FAILS, AUTO_RECHARGE_THRESHOLDS } from "./auto-recharge-options";
import { formatDay, won } from "./format";
import { prefersMobileCheckout, REDIRECT_WAIT_MS } from "./purchase-dialog";

const prices = CHARGE_PRODUCTS.map((p) => p.price);

/** 자동결제(정기결제) 이용 조건. 카드 등록 창으로 보내기 전에 보여 주고 동의를 받는다 */
const TERMS = [
  `자동 충전을 켜 두면 ${POINT_NAME} 잔액이 정한 기준(${AUTO_RECHARGE_THRESHOLDS.map((v) => v.toLocaleString()).join("·")}${POINT_NAME}) 아래로 내려갈 때 등록한 카드로 결제돼요.`,
  `한 번에 결제되는 금액은 자동 충전에서 고른 충전 상품 금액(${won(Math.min(...prices))}~${won(Math.max(...prices))})이고, 결제되면 그 상품의 ${POINT_NAME}이 바로 들어와요.`,
  `${AUTO_RECHARGE_INTERVAL_MS / 60_000}분 안에는 다시 결제하지 않고, 결제가 ${AUTO_RECHARGE_MAX_FAILS}번 연속 실패하면 자동 충전이 꺼져요. 결제와 실패는 알림으로 알려 드려요.`,
  "상점 › 자동 충전에서 언제든 자동 충전을 끄거나 카드를 삭제해 해지할 수 있고, 해지한 뒤에는 결제되지 않아요.",
  "자동 충전으로 결제한 충전분도 결제일로부터 7일 이내이고 사용하지 않았다면 청약철회할 수 있어요.",
  `카드번호는 결제사(한국결제네트웍스)가 보관해요. ${APP_NAME}은 결제사가 발급한 결제 키와 카드사·가린 카드번호만 보관해요.`,
];

/**
 * 자동 충전 카드(퍼스트페이 정기결제). 등록·변경은 자동결제 동의를 받은 뒤 KPN 카드 등록 창으로 보내고,
 * 등록이 끝나면 창이 결과 화면(/store/card)으로 돌려보낸다. 삭제하면 자동 충전도 꺼진다.
 */
export function BillingCardPanel({ card }: { card: BillingCardSummary | null }) {
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function onOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) setAgreed(false);
  }

  function onRegister() {
    startTransition(async () => {
      const result = await registerBillingCard({ agreed });
      if (!result.ok) return void toast.error(result.error);
      setOpen(false);
      setAgreed(false);
      // 등록이 끝나면 카드 등록 창이 결과 화면으로 돌려보낸다.
      window.location.assign(prefersMobileCheckout() ? result.data.mobileUrl : result.data.pcUrl);
      await new Promise((resolve) => setTimeout(resolve, REDIRECT_WAIT_MS));
    });
  }

  function onDelete() {
    startTransition(async () => {
      const result = await deleteBillingCard();
      if (!result.ok) return void toast.error(result.error);
      toast.success("카드를 삭제했어요", { description: "자동 충전도 함께 꺼졌어요." });
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-background/40 p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <CreditCard className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {card ? (
          <>
            <p className="flex items-center gap-1.5 text-sm font-medium">
              {card.issuer}
              <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground">
                {card.checkCard ? "체크" : "신용"}
              </span>
            </p>
            <p className="text-xs tabular-nums text-muted-foreground">
              {card.cardNo || "카드번호 정보 없음"} · {formatDay(card.registeredAt)} 등록
            </p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium">자동 충전에 쓸 카드를 등록해 주세요</p>
            <p className="text-xs leading-relaxed text-muted-foreground">KPN 카드 등록 창에서 본인인증 후 등록해요. 등록한 카드로만 자동 충전돼요.</p>
          </>
        )}
      </div>
      <div className="flex shrink-0 gap-1.5">
        {card ? (
          <>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setOpen(true)} className="rounded-lg">
              카드 변경
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmDelete(true)} className="rounded-lg">
              {pending && !open && <Loader2 className="animate-spin" />}
              삭제
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" disabled={pending} onClick={() => setOpen(true)} className="bg-brand rounded-lg font-semibold text-white">
            {pending && !open && <Loader2 className="animate-spin" />}
            카드 등록
          </Button>
        )}
      </div>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              <CreditCard className="size-4 text-primary" />
              {card ? "자동 충전 카드 변경" : "자동 충전 카드 등록"}
            </DialogTitle>
            <DialogDescription>
              한국결제네트웍스(KPN) 카드 등록 창에서 약관 동의와 휴대폰 본인인증을 거쳐 카드를 등록해요.
              {card && " 새 카드를 등록하면 지금 카드는 삭제돼요."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/30 p-3.5">
            <p className="text-sm font-semibold">자동결제(정기결제) 이용 안내</p>
            <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
              {TERMS.map((t) => (
                <li key={t} className="flex gap-1.5">
                  <span aria-hidden>·</span>
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
            <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" disabled={pending} />
            <span>
              <b className="font-semibold text-foreground">[필수]</b> 위 내용을 확인했고, 등록한 카드로 자동 충전 금액이 결제되는 것(정기결제)에
              동의해요.
            </span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              취소
            </Button>
            <Button type="button" onClick={onRegister} disabled={!agreed || pending} className="bg-brand font-semibold text-white">
              {pending && <Loader2 className="animate-spin" />}
              카드 등록하기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmAction
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="카드를 삭제할까요?"
        description="자동 충전도 함께 꺼지고, 결제사에 등록된 결제 키도 지워요. 다시 쓰려면 카드를 새로 등록해야 해요."
        confirmLabel="삭제"
        destructive
        onConfirm={onDelete}
      />
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Gift, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { rememberStoreReturn } from "@/components/store/store-return";
import { donate, donationWallet } from "@/lib/actions/donations";
import { DONATION_AMOUNTS, DONATION_MAX, DONATION_MESSAGE_MAX, DONATION_MIN, DONATION_STAR_RATE, DONATION_STAR_RATE_HIGH, POINT_NAME, STAR_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

export type DonateTarget = {
  userId: string;
  name: string;
  /** 캐릭터에서 후원하면 응원 메시지가 그 캐릭터의 댓글로 남는다 */
  character?: { id: string; name: string } | null;
};

export function DonateDialog({
  target,
  open,
  onOpenChange,
}: {
  target: DonateTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // null: 아직 모름, undefined: 못 읽음(서버가 후원할 때 다시 확인한다)
  const [paid, setPaid] = useState<number | null | undefined>(null);
  const [amount, setAmount] = useState<number>(DONATION_AMOUNTS[0]);
  const [custom, setCustom] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const command = useRef<{ key: string; body: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    donationWallet().catch(() => null).then((res) => {
      if (alive) setPaid(res ? (res.ok ? res.data.paid : 0) : undefined);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const value = custom ? Number(custom) : amount;
  const valid = Number.isInteger(value) && value >= DONATION_MIN && value <= DONATION_MAX;
  const short = typeof paid === "number" && valid && value > paid;

  const pick = (v: number) => {
    setAmount(v);
    setCustom("");
  };

  const submit = () =>
    startTransition(async () => {
      if (!valid) return void toast.error(`${DONATION_MIN.toLocaleString()}~${DONATION_MAX.toLocaleString()}${POINT_NAME} 사이 정수로 입력해 주세요`);
      const body = JSON.stringify([target.userId, target.character?.id, value, message.trim()]);
      if (command.current?.body !== body) command.current = { body, key: crypto.randomUUID() };
      const res = await donate({
        commandId: command.current.key,
        toUserId: target.userId,
        characterId: target.character?.id,
        amount: value,
        message: message.trim(),
      });
      if (!res.ok) return void toast.error(res.error);
      command.current = null;
      setPaid(res.data.paid);
      setMessage("");
      toast.success("후원했어요! 따뜻한 응원이 제작자에게 전해졌어요");
      onOpenChange(false);
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Gift className="size-5 text-primary" />
            {target.character ? `'${target.character.name}' 응원하기` : `${target.name}님 후원하기`}
          </DialogTitle>
          <DialogDescription>
            충전한 {POINT_NAME} 보유 {typeof paid === "number" ? <strong className="text-foreground tabular-nums">{paid.toLocaleString()}</strong> : paid === null ? "확인 중" : "확인하지 못했어요"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Label>후원 금액</Label>
          <div className="grid grid-cols-3 gap-2">
            {DONATION_AMOUNTS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => pick(v)}
                className={cn(
                  "rounded-xl border px-2 py-2 text-sm font-medium tabular-nums transition-colors hover:bg-muted/60",
                  !custom && amount === v && "border-primary/70 bg-primary/12 text-foreground",
                )}
              >
                {v.toLocaleString()}
              </button>
            ))}
            <button
              type="button"
              disabled={!paid || paid < DONATION_MIN}
              onClick={() => paid && setCustom(String(Math.min(paid, DONATION_MAX)))}
              className="rounded-xl border px-2 py-2 text-sm font-medium transition-colors hover:bg-muted/60 disabled:opacity-40"
            >
              전액
            </button>
          </div>
          <Input
            inputMode="numeric"
            placeholder={`직접 입력 (${DONATION_MIN.toLocaleString()}~${DONATION_MAX.toLocaleString()})`}
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, "").slice(0, 7))}
            aria-invalid={Boolean(custom) && !valid}
          />
          {custom && !valid && (
            <p className="text-xs text-destructive">
              {DONATION_MIN.toLocaleString()}~{DONATION_MAX.toLocaleString()}
              {POINT_NAME} 사이로 입력해 주세요
            </p>
          )}
          {short && <p className="text-xs text-destructive">{(value - paid).toLocaleString()}{POINT_NAME} 모자라요 · 보너스·앱 충전분 제외</p>}
        </div>

        {!short && <div className="flex flex-col gap-2">
          <Label htmlFor="donation-message">응원 메시지 (선택)</Label>
          <Textarea
            id="donation-message"
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, DONATION_MESSAGE_MAX))}
            placeholder={target.character ? "캐릭터 댓글로 남아요" : "제작자에게 전할 말"}
            className="min-h-20"
          />
          <span className="self-end text-xs text-muted-foreground">
            {message.length} / {DONATION_MESSAGE_MAX}
          </span>
        </div>}

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          {short ? (
            <Button asChild size="lg" className="bg-brand w-full text-white">
              <Link href="/store" onNavigate={rememberStoreReturn}>충전하기</Link>
            </Button>
          ) : (
            <Button size="lg" className="bg-brand w-full text-white" disabled={pending || !valid || paid === null} onClick={submit}>
              {pending && <Loader2 className="animate-spin" />}
              {valid ? `${value.toLocaleString()}${POINT_NAME} 후원하기` : "후원하기"}
            </Button>
          )}
          {valid && !short && (
            <p className="text-center text-xs text-muted-foreground">
              환불되지 않아요 · 제작자에게 {Math.floor(value * DONATION_STAR_RATE).toLocaleString()}~{Math.floor(value * DONATION_STAR_RATE_HIGH).toLocaleString()}{STAR_NAME}
            </p>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

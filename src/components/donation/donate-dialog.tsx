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
  const [paid, setPaid] = useState<number | null>(null);
  const [amount, setAmount] = useState<number>(DONATION_AMOUNTS[0]);
  const [custom, setCustom] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const command = useRef<{ key: string; body: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    donationWallet().then((res) => {
      if (alive) setPaid(res.ok ? res.data.paid : 0);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const value = custom ? Number(custom) : amount;
  const valid = Number.isInteger(value) && value >= DONATION_MIN && value <= DONATION_MAX;
  const enough = paid === null || value <= paid;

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
            {target.character
              ? `${target.name}님이 만든 캐릭터를 응원해 보세요. 응원 메시지는 캐릭터 댓글로 남아요.`
              : "제작자의 다음 작품을 응원해 보세요."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm">
          <span className="text-muted-foreground">후원 가능한 충전 {POINT_NAME}</span>
          <span className="flex items-center gap-2 font-semibold tabular-nums">
            {paid === null ? <Loader2 className="size-4 animate-spin" /> : `${paid.toLocaleString()}${POINT_NAME}`}
            <Link href="/points" className="text-xs font-medium text-primary">
              충전
            </Link>
          </span>
        </div>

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
          {valid && !enough && <p className="text-xs text-destructive">충전한 {POINT_NAME}이 부족해요</p>}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="donation-message">응원 메시지 (선택)</Label>
          <Textarea
            id="donation-message"
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, DONATION_MESSAGE_MAX))}
            placeholder="제작자에게 전할 말을 남겨 주세요"
            className="min-h-20"
          />
          <span className="self-end text-xs text-muted-foreground">
            {message.length} / {DONATION_MESSAGE_MAX}
          </span>
        </div>

        <ul className="flex flex-col gap-1 rounded-xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
          <li>· 충전한 {POINT_NAME}으로만 후원할 수 있어요. 보너스 {POINT_NAME}은 쓸 수 없어요.</li>
          <li>
            · 제작자에게는 후원액의 {Math.round(DONATION_STAR_RATE * 100)}%(베스트 등급 이상 {Math.round(DONATION_STAR_RATE_HIGH * 100)}%)인{" "}
            {valid ? `${Math.floor(value * DONATION_STAR_RATE).toLocaleString()}~${Math.floor(value * DONATION_STAR_RATE_HIGH).toLocaleString()}` : "-"}
            {STAR_NAME}이 적립돼요.
          </li>
          <li>· 후원한 {POINT_NAME}은 환불되지 않아요.</li>
        </ul>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button className="bg-brand text-white" disabled={pending || !valid || !enough} onClick={submit}>
            {pending && <Loader2 className="animate-spin" />}
            {valid ? `${value.toLocaleString()}${POINT_NAME} 후원하기` : "후원하기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

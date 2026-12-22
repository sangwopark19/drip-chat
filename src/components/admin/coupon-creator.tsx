"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCoupon } from "@/lib/actions/admin-site";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { fromLocalInput } from "./format";

const EMPTY = { kind: "grant", code: "", title: "", reward: "", maxBonus: "50000", expiresDays: "30", maxRedemptions: "", startsAt: "", endsAt: "" };

const KINDS = [
  { value: "grant", label: "크라운 지급", hint: "등록하면 정한 만큼 보너스를 바로 줘요." },
  { value: "charge_double", label: "충전 2배", hint: "받아 두었다가 회원이 고른 충전 한 번에 충전한 만큼(최대 선물까지) 보너스를 더 줘요. 그 충전에는 상품 보너스가 붙지 않아요." },
] as const;

export function CouponCreator() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [pending, startTransition] = useTransition();
  const set = (key: keyof typeof EMPTY, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const optionalInt = (v: string) => (v.trim() === "" ? null : Number(v));

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const double = form.kind === "charge_double";
    const reward = double ? 0 : Number(form.reward);
    if (!double && (!Number.isInteger(reward) || reward <= 0)) return void toast.error("보상은 1 이상의 정수로 입력하세요");
    const notInt = (v: string) => v.trim() !== "" && !/^\d+$/.test(v.trim());
    if (double && notInt(form.maxBonus)) return void toast.error("최대 선물은 정수로 입력하세요");
    if (notInt(form.expiresDays)) return void toast.error("유효기간은 정수로 입력하세요");
    if (notInt(form.maxRedemptions)) return void toast.error("최대 사용 수는 정수로 입력하세요");
    startTransition(async () => {
      const result = await createCoupon({
        code: form.code,
        title: form.title,
        kind: double ? "charge_double" : "grant",
        reward,
        maxBonus: double ? optionalInt(form.maxBonus) : null,
        bonusExpiresDays: optionalInt(form.expiresDays),
        maxRedemptions: optionalInt(form.maxRedemptions),
        startsAt: fromLocalInput(form.startsAt),
        endsAt: fromLocalInput(form.endsAt),
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`쿠폰을 만들었어요: ${result.data.code}`);
      setForm(EMPTY);
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <DialogTrigger asChild>
        <Button className="h-9 rounded-xl px-3.5">
          <Plus /> 쿠폰 만들기
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>새 쿠폰</DialogTitle>
          <DialogDescription>사용자당 한 번만 쓸 수 있고, 보상은 보너스 {POINT_NAME}으로 지급돼요.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>종류</Label>
            <div role="radiogroup" aria-label="쿠폰 종류" className="grid grid-cols-2 gap-2">
              {KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  role="radio"
                  aria-checked={form.kind === k.value}
                  onClick={() => set("kind", k.value)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                    form.kind === k.value ? "border-primary/60 bg-primary/10 text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">{KINDS.find((k) => k.value === form.kind)?.hint}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-code">코드</Label>
              <Input
                id="coupon-code"
                value={form.code}
                onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
                maxLength={32}
                placeholder="WELCOME2026"
                className="font-mono uppercase"
                required
              />
              <span className="text-[11px] text-muted-foreground">영문 대문자·숫자·-·_ 4~32자</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-title">이름</Label>
              <Input id="coupon-title" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={60} placeholder="가을 맞이 선물" required />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {form.kind === "charge_double" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="coupon-max-bonus">최대 선물 ({POINT_NAME})</Label>
                <Input
                  id="coupon-max-bonus"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={form.maxBonus}
                  onChange={(e) => set("maxBonus", e.target.value)}
                  placeholder="비우면 충전한 만큼"
                />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="coupon-reward">보상 ({POINT_NAME})</Label>
                <Input id="coupon-reward" type="number" inputMode="numeric" min={1} value={form.reward} onChange={(e) => set("reward", e.target.value)} required />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-days">보너스 유효기간(일)</Label>
              <Input
                id="coupon-days"
                type="number"
                inputMode="numeric"
                min={1}
                value={form.expiresDays}
                onChange={(e) => set("expiresDays", e.target.value)}
                placeholder={form.kind === "charge_double" ? "비우면 30일" : "비우면 만료 없음"}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-max">최대 사용 수</Label>
              <Input
                id="coupon-max"
                type="number"
                inputMode="numeric"
                min={1}
                value={form.maxRedemptions}
                onChange={(e) => set("maxRedemptions", e.target.value)}
                placeholder="비우면 무제한"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-start">시작</Label>
              <Input id="coupon-start" type="datetime-local" value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
              <span className="text-[11px] text-muted-foreground">비우면 바로 사용 가능</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="coupon-end">종료</Label>
              <Input id="coupon-end" type="datetime-local" value={form.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
              <span className="text-[11px] text-muted-foreground">{form.kind === "charge_double" ? "충전 2배는 꼭 넣어요. 이때까지 등록하고 충전해야 선물이 붙어요" : "비우면 기한 없음"}</span>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              만들기
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

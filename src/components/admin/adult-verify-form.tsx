"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { setAdultVerified } from "@/app/(main)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AdultVerifyForm() {
  const [email, setEmail] = useState("");
  const [pending, startTransition] = useTransition();
  const [last, setLast] = useState<{ name: string; email: string; adultVerified: boolean } | null>(null);

  function submit(verified: boolean) {
    if (!email.trim()) return void toast.error("이메일을 입력하세요");
    startTransition(async () => {
      const result = await setAdultVerified({ email, verified });
      if (!result.ok) return void toast.error(result.error);
      setLast(result.data);
      toast.success(`${result.data.name}님의 성인 인증을 ${result.data.adultVerified ? "승인" : "해제"}했어요`);
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submit(true);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Label htmlFor="adult-email">사용자 이메일</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="adult-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="user@example.com"
          className="h-9 flex-1 rounded-xl px-3"
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={pending} className="h-9 flex-1 rounded-xl px-3.5 sm:flex-none">
            {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            인증 승인
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => submit(false)}
            className="h-9 flex-1 rounded-xl px-3.5 sm:flex-none"
          >
            <ShieldOff /> 인증 해제
          </Button>
        </div>
      </div>
      {last && (
        <p className="text-xs text-muted-foreground">
          최근 처리: {last.name} ({last.email}) →{" "}
          <span className={last.adultVerified ? "font-semibold text-emerald-400" : "font-semibold text-rose-400"}>
            {last.adultVerified ? "성인 인증됨" : "인증 해제됨"}
          </span>
        </p>
      )}
    </form>
  );
}

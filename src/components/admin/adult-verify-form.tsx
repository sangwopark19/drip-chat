"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Loader2, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { revokeAdultVerification } from "@/app/(main)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** 이메일로 성인 인증을 해제한다. 운영자는 성인 인증을 줄 수 없다(휴대폰 본인확인으로만 인증). */
export function AdultVerifyForm() {
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const [last, setLast] = useState<{ name: string; email: string } | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim()) return void toast.error("이메일을 입력하세요");
    startTransition(async () => {
      const result = await revokeAdultVerification({ email, note });
      if (!result.ok) return void toast.error(result.error);
      setLast(result.data);
      setNote("");
      toast.success(`${result.data.name}님의 성인 인증을 해제했어요`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adult-email">사용자 이메일</Label>
          <Input
            id="adult-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="user@example.com"
            className="h-9 rounded-xl px-3"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adult-note">사유(내부 기록)</Label>
          <Input
            id="adult-note"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder="예: 계정 대여 신고 확인"
            className="h-9 rounded-xl px-3"
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending} className="h-9 rounded-xl px-3.5">
          {pending ? <Loader2 className="animate-spin" /> : <ShieldOff />}
          인증 해제
        </Button>
      </div>
      {last && (
        <p className="text-xs text-muted-foreground">
          최근 처리: {last.name} ({last.email}) → <span className="font-semibold text-rose-400">인증 해제됨</span>
        </p>
      )}
    </form>
  );
}

"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addBetaCreatorEmails, correctBetaCreatorAddress } from "@/lib/actions/beta-creator-crowns";

export function BetaCreatorRecipientsForm() {
  const [emails, setEmails] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-5">
      <form className="flex flex-col items-start gap-2" onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await addBetaCreatorEmails(emails);
          if (!result.ok) return setMessage(result.error);
          const { total, complete, granted } = result.data;
          setMessage(`유효한 선정 주소 ${total}개 중 지급 완료 ${complete}명(이번 지급 ${granted}명), 가입·인증 대기 ${total - complete}명`);
          setEmails("");
        });
      }}>
        <Label htmlFor="beta-emails">선정 이메일</Label>
        <Textarea id="beta-emails" value={emails} onChange={(event) => setEmails(event.target.value)} disabled={pending}
          placeholder="이메일을 줄바꿈이나 쉼표로 구분해 입력하세요" required />
        <Button type="submit" disabled={pending || !emails.trim()}>{pending ? "등록 중…" : "선정 명단에 등록"}</Button>
      </form>
      <Link href="/beta/creator" className="text-sm text-primary underline">제작자용 지원금 수령 페이지</Link>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">미지급 선정 주소 정정</summary>
        <form className="mt-3 flex flex-col items-start gap-2" onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          startTransition(async () => {
            const result = await correctBetaCreatorAddress(String(data.get("previous") ?? ""), String(data.get("corrected") ?? ""));
            setMessage(result.ok ? "확인한 새 주소로 정정했어요." : result.error);
            if (result.ok) form.reset();
          });
        }}>
          <Label htmlFor="beta-previous">기존 선정 주소</Label>
          <Input required type="email" id="beta-previous" name="previous" />
          <Label htmlFor="beta-corrected">신청자에게 확인한 새 주소</Label>
          <Input required type="email" id="beta-corrected" name="corrected" />
          <Button type="submit" variant="outline" disabled={pending}>확인한 주소로 정정</Button>
        </form>
      </details>
      <p role="status" className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

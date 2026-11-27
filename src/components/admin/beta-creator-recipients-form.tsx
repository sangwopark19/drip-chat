"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addBetaCreatorEmails } from "@/lib/actions/beta-creator-crowns";

export function BetaCreatorRecipientsForm() {
  const [emails, setEmails] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <form className="flex flex-col items-start gap-2" onSubmit={(event) => {
      event.preventDefault();
      startTransition(async () => {
        const result = await addBetaCreatorEmails(emails);
        if (!result.ok) return setMessage(result.error);
        const { total, complete, granted } = result.data;
        setMessage(`등록한 ${total}명 중 지급 완료 ${complete}명(이번 지급 ${granted}명), 가입·인증 대기 ${total - complete}명`);
        setEmails("");
      });
    }}>
      <Label htmlFor="beta-emails">선정 이메일</Label>
      <Textarea id="beta-emails" value={emails} onChange={(event) => setEmails(event.target.value)} disabled={pending}
        placeholder="이메일을 줄바꿈이나 쉼표로 구분해 입력하세요" required />
      <Button type="submit" disabled={pending || !emails.trim()}>{pending ? "등록 중…" : "선정 명단에 등록"}</Button>
      <p role="status" className="text-sm text-muted-foreground">{message}</p>
    </form>
  );
}

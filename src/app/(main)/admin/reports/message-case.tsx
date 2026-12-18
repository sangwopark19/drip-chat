"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { manageMessageReport } from "./message-case-actions";

export function MessageCase({ id, mine }: { id: string; mine: boolean }) {
  const [pending, run] = useTransition();
  const [evidence, show] = useState<{
    items: { id: string; text: string; role: string }[];
    detail: string;
    image?: { format: "png" | "webp"; bytes: string };
  }>();
  function act(action: "claim" | "read" | "close") {
    run(async () => {
      const result = await manageMessageReport(id, action);
      if (!result) return void toast.error("담당자와 처리 상태를 확인해 주세요.");
      if (result === true) show(undefined);
      else show(result);
    });
  }

  if (!mine)
    return (
      <Button disabled={pending} onClick={() => act("claim")}>
        담당하기
      </Button>
    );
  return evidence ? (
    <div className="grid gap-3">
      {evidence.image && (
        <Image
          unoptimized
          width={600}
          height={600}
          className="h-auto max-w-full rounded-xl"
          alt="신고자가 제출한 장면 사본"
          src={`data:image/${evidence.image.format};base64,${evidence.image.bytes}`}
        />
      )}
      {evidence.items.map((item, i) => (
        <div key={item.id} className="rounded-xl bg-muted p-3">
          <strong>{i === 0 ? "신고한 답변" : item.role === "user" ? "선택한 사용자 메시지" : "선택한 AI 답변"}</strong>
          <p className="whitespace-pre-wrap break-words">{item.text}</p>
        </div>
      ))}
      {evidence.detail && <p className="whitespace-pre-wrap break-words">{evidence.detail}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => show(undefined)}>
          가리기
        </Button>
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() => {
            if (window.confirm("처리를 종료하면 신고 사본과 추가 설명이 삭제돼요. 종료할까요?")) act("close");
          }}
        >
          처리 종료 및 사본 삭제
        </Button>
      </div>
    </div>
  ) : (
    <Button disabled={pending} onClick={() => act("read")}>
      제출한 내용 확인
    </Button>
  );
}

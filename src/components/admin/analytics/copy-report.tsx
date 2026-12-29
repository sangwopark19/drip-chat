"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyReport({ text }: { text: string }) {
  return <Button type="button" size="sm" className="rounded-lg" onClick={async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("복사했어요. 메신저에 붙여 넣으세요.");
    } catch {
      toast.error("복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.");
    }
  }}><Copy /> 보고용 복사</Button>;
}

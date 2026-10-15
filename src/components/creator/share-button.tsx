"use client";

import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Web Share API가 있으면 공유 시트를, 없으면 링크 복사를 한다. */
export async function shareLink(path: string, title: string, text?: string) {
  const url = new URL(path, window.location.origin).toString();
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (err) {
      // 사용자가 공유 시트를 닫은 경우는 조용히 끝낸다.
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success("링크를 복사했어요");
  } catch {
    toast.error("링크를 복사하지 못했어요");
  }
}

export function ShareButton({
  path,
  title,
  text,
  className,
  iconOnly,
}: {
  path: string;
  title: string;
  text?: string;
  className?: string;
  iconOnly?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size={iconOnly ? "icon-lg" : "lg"}
      className={cn("rounded-full", !iconOnly && "px-4", className)}
      aria-label="공유하기"
      onClick={() => void shareLink(path, title, text)}
    >
      <Share2 />
      {!iconOnly && "공유"}
    </Button>
  );
}

"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 좁은 화면에서만 접어 두는 묶음 (순위 목록의 6위부터). 넓은 화면(lg)에서는 늘 펼쳐져 있다.
 * 감싸는 요소가 display: contents라서 안의 줄들이 바깥 목록(그리드)의 칸에 그대로 들어간다.
 */
export function MobileFold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={cn("contents", !open && "max-lg:hidden")}>{children}</div>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 flex h-10 items-center justify-center gap-1 rounded-xl bg-muted text-xs font-medium text-muted-foreground transition hover:text-foreground lg:hidden"
        >
          {label} <ChevronDown aria-hidden className="size-4" />
        </button>
      )}
    </>
  );
}

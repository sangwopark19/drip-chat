"use client";

import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { NIGHT_CLASS, NIGHT_STYLE } from "./palette";

/** 창은 body 아래에 그려져 바탕의 색을 물려받지 못하므로 같은 색을 다시 건다. */
export function NightDialog({ open, onClose, title, description, className, children }: {
  open: boolean; onClose: () => void; title: string; description: string; className?: string; children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent showCloseButton={false} style={NIGHT_STYLE} overlayClassName="bg-black/60"
        className={cn(NIGHT_CLASS, "max-h-[92dvh] overflow-y-auto border border-border bg-popover p-5", className)}>
        <DialogTitle className="break-keep text-lg font-bold leading-snug">{title}</DialogTitle>
        <DialogDescription className="break-keep text-sm leading-relaxed">{description}</DialogDescription>
        <div className="flex flex-col gap-2">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

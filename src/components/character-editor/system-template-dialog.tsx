"use client";

import type { ComponentType } from "react";
import { Check, Clapperboard, LayoutTemplate, MessagesSquare, SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { isCustomTemplate, SYSTEM_TEMPLATE_OPTIONS, type SystemTemplate } from "@/lib/system-template";

const ICONS: Record<(typeof SYSTEM_TEMPLATE_OPTIONS)[number]["value"], ComponentType<{ className?: string }>> = {
  default: LayoutTemplate,
  roleplay: MessagesSquare,
  simulation: Clapperboard,
  custom: SlidersHorizontal,
};

/** 투킷 「시스템 템플릿 선택」 창: 4종 중 하나를 고르면 바로 적용하고 닫는다. */
export function SystemTemplateDialog({
  open,
  onOpenChange,
  value,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: SystemTemplate;
  onChange: (template: SystemTemplate) => void;
}) {
  // 프롬프트 확장(custom_plus)도 선택 창에서는 커스텀 템플릿이다.
  const current = isCustomTemplate(value) ? "custom" : value;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>시스템 템플릿 선택</DialogTitle>
          <DialogDescription>원하는 템플릿을 선택해 주세요</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2" role="radiogroup" aria-label="시스템 템플릿">
          {SYSTEM_TEMPLATE_OPTIONS.map((option) => {
            const Icon = ICONS[option.value];
            const checked = current === option.value;
            return (
              <li key={option.value}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => {
                    // 커스텀을 다시 고르면 프롬프트 확장 설정을 그대로 둔다.
                    if (!(option.value === "custom" && isCustomTemplate(value))) onChange(option.value);
                    onOpenChange(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                    checked ? "border-primary bg-primary/10" : "border-border hover:bg-accent/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-lg",
                      checked ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground",
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-semibold">{option.label}</span>
                    <span className="text-xs leading-relaxed text-muted-foreground">{option.description}</span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border",
                      checked ? "border-primary bg-primary text-primary-foreground" : "border-input",
                    )}
                  >
                    {checked && <Check className="size-3.5" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

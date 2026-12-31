import type { ComponentProps, ReactNode } from "react";
import { IntentLink } from "@/components/layout/intent-link";
import { cn } from "@/lib/utils";

/** 칩의 누름 자리(44px). IntentLink가 아닌 링크나 메뉴 단추를 칩으로 만들 때 ChipPill과 함께 쓴다 */
export const CHIP_BOX = "group/chip inline-flex min-h-11 shrink-0 items-center rounded-full outline-none focus-visible:outline-none";
const PILL =
  "flex h-9 items-center gap-1 rounded-full border border-border px-[0.9375rem] text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors group-hover/chip:text-foreground group-focus-visible/chip:outline-2 group-focus-visible/chip:outline-offset-2 group-focus-visible/chip:outline-primary group-disabled/chip:opacity-50";
const ON = "border-foreground bg-foreground text-background group-hover/chip:text-background";

type Common = { selected?: boolean; children: ReactNode; className?: string };

/** 칩에서 보이는 알약(36px) */
export function ChipPill({ selected = false, children, className }: Common) {
  return <span className={cn(PILL, selected && ON, className)}>{children}</span>;
}

/** 고르는 알약. 보이는 높이는 36px, 누름 자리는 44px이다. href를 주면 링크, 없으면 버튼이 된다. */
export function Chip({ selected = false, children, className, ...props }: Common & (
  | ({ href: string } & Omit<ComponentProps<typeof IntentLink>, "children" | "className">)
  | ({ href?: undefined } & Omit<ComponentProps<"button">, "children" | "className">)
)) {
  const pill = <ChipPill selected={selected} className={className}>{children}</ChipPill>;
  if (props.href !== undefined) return <IntentLink {...props} aria-current={selected ? "true" : undefined} className={CHIP_BOX}>{pill}</IntentLink>;
  return <button type="button" aria-pressed={selected} {...props} className={CHIP_BOX}>{pill}</button>;
}

/** 칩 한 줄. 넘치면 화면 끝까지 이어 옆으로 넘긴다. */
export function ChipRow({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}
      className={cn("scrollbar-none -mx-[var(--catalog-gutter)] flex gap-2 overflow-x-auto px-[var(--catalog-gutter)]", className)}>
      {children}
    </div>
  );
}

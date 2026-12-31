import type { ComponentProps } from "react";
import { Button as BaseButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TAP } from "./tap";

/** 편집기 안의 버튼. 작게 그려도 누름 자리는 어느 화면에서나 44px이다. 채운 로즈(기본 모양)는 하단 줄과 창의 주 버튼에만 쓴다 */
export function Button({ className, ...props }: ComponentProps<typeof BaseButton>) {
  return <BaseButton className={cn(TAP, className)} {...props} />;
}

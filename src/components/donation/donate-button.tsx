"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DonateDialog, type DonateTarget } from "./donate-dialog";

/** 후원 다이얼로그를 여는 버튼. 비로그인이면 로그인 화면으로 보낸다. */
export function DonateButton({
  target,
  loggedIn,
  loginNext,
  className,
  variant = "outline",
  children,
}: {
  target: DonateTarget;
  loggedIn: boolean;
  /** 로그인 후 돌아올 경로 */
  loginNext: string;
  className?: string;
  variant?: "outline" | "default" | "secondary";
  children?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size="lg"
        className={cn("rounded-full px-4", variant === "default" && "bg-primary text-primary-foreground", className)}
        onClick={() => (loggedIn ? setOpen(true) : router.push(`/login?next=${encodeURIComponent(loginNext)}`))}
      >
        <Gift />
        {children ?? "후원하기"}
      </Button>
      {loggedIn && <DonateDialog target={target} open={open} onOpenChange={setOpen} />}
    </>
  );
}

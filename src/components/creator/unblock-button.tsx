"use client";

import { useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toggleContentBlock, toggleUserBlock } from "@/lib/actions/blocks";

/** 차단 해제 버튼: 사용자(제작자) 또는 캐릭터 */
export function UnblockButton({ kind, id, label = "차단 해제", size }: { kind: "user" | "character"; id: string; label?: string; size?: "lg" }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size={size}
      className="px-4"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = kind === "user" ? await toggleUserBlock(id) : await toggleContentBlock({ kind: "character", value: id });
          if (!res.ok) return void toast.error(res.error);
          toast.success("차단을 해제했어요");
        })
      }
    >
      {pending && <Loader2 className="animate-spin" />}
      {label}
    </Button>
  );
}

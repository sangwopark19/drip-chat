"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    const { error } = await authClient.signOut();
    if (error) {
      toast.error("로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setPending(false);
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <Button type="button" variant="outline" onClick={onClick} disabled={pending} className="h-9 rounded-xl px-3.5">
      {pending ? <Loader2 className="size-4 animate-spin" /> : <LogOut />}
      로그아웃
    </Button>
  );
}

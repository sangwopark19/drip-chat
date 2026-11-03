"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelWithdrawal } from "@/lib/actions/account";
import { authClient } from "@/lib/auth-client";

/** 탈퇴 대기 화면의 철회·로그아웃 버튼 */
export function WithdrawalActions() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function restore() {
    startTransition(async () => {
      const result = await cancelWithdrawal();
      if (!result.ok) return void toast.error(result.error);
      toast.success("탈퇴를 철회했어요. 다시 만나서 반가워요.");
      router.push("/");
      router.refresh();
    });
  }

  function signOut() {
    startTransition(async () => {
      await authClient.signOut().catch(() => undefined);
      router.push("/");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" onClick={restore} disabled={pending} className="h-11 rounded-xl">
        {pending && <Loader2 className="size-4 animate-spin" />}
        탈퇴 철회하고 계속 이용하기
      </Button>
      <Button type="button" variant="ghost" onClick={signOut} disabled={pending} className="h-10 rounded-xl text-muted-foreground">
        로그아웃
      </Button>
    </div>
  );
}

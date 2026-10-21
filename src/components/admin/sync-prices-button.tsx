"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { syncPrices } from "@/app/(main)/admin/actions";
import { Button } from "@/components/ui/button";

export function SyncPricesButton() {
  const [pending, startTransition] = useTransition();

  function onSync() {
    startTransition(async () => {
      const result = await syncPrices();
      if (!result.ok) return void toast.error(result.error);
      const { synced, filled } = result.data;
      toast.success(`단가 ${synced}개를 받았어요`, {
        description: filled ? `단가가 없어 비어 있던 원가 ${filled}건을 채웠어요` : undefined,
      });
    });
  }

  return (
    <Button type="button" variant="outline" onClick={onSync} disabled={pending} className="h-9 rounded-xl px-3.5">
      {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      Venice 단가 동기화
    </Button>
  );
}

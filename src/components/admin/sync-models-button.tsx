"use client";

import { useState, useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { syncModels } from "@/app/(main)/admin/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

export function SyncModelsButton() {
  const [addMissing, setAddMissing] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSync() {
    startTransition(async () => {
      const result = await syncModels(addMissing);
      if (!result.ok) return void toast.error(result.error);
      const { fetched, updated, added, missing } = result.data;
      toast.success(`동기화 완료: 갱신 ${updated}개 · 추가 ${added}개`, {
        description:
          `Venice 텍스트 모델 ${fetched}개` +
          (missing.length ? ` · Venice에 없는 모델 ${missing.length}개: ${missing.join(", ")}` : ""),
        duration: missing.length ? 10_000 : 4_000,
      });
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor="sync-add-missing" className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
        <Checkbox id="sync-add-missing" checked={addMissing} onCheckedChange={(v) => setAddMissing(v === true)} />
        새 모델도 비활성 상태로 추가
      </label>
      <Button type="button" onClick={onSync} disabled={pending} className="h-9 rounded-xl px-3.5">
        {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
        Venice 모델 동기화
      </Button>
    </div>
  );
}

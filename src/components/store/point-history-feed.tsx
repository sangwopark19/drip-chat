"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PointHistory, type PointHistoryItem } from "@/components/points/point-history";
import { Button } from "@/components/ui/button";
import { loadPointHistory } from "@/lib/actions/store";

type Cursor = { createdAt: string; id: string } | null;

/** 드립 내역 + 더 보기 (필터가 바뀌면 key로 새로 만든다) */
export function PointHistoryFeed({ filter, initial, initialCursor }: { filter: string; initial: PointHistoryItem[]; initialCursor: Cursor }) {
  const [items, setItems] = useState(initial);
  const [cursor, setCursor] = useState(initialCursor);
  const [pending, startTransition] = useTransition();

  function onMore() {
    if (!cursor) return;
    startTransition(async () => {
      const result = await loadPointHistory({ filter, cursor });
      if (!result.ok) return void toast.error(result.error);
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...result.data.items.filter((i) => !seen.has(i.id))];
      });
      setCursor(result.data.nextCursor);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <PointHistory items={items} />
      {cursor && (
        <Button type="button" variant="outline" onClick={onMore} disabled={pending} className="h-10 self-center rounded-xl px-6">
          {pending && <Loader2 className="animate-spin" />}더 보기
        </Button>
      )}
    </div>
  );
}

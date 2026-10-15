"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STAR_NAME } from "@/lib/config";
import type { CharacterEarning } from "@/lib/queries/creator";

const SORTS = [
  { value: "total", label: "누적순" },
  { value: "yesterday", label: "어제 적립순" },
  { value: "recent", label: "최근 적립순" },
  { value: "chats", label: "대화 많은 순" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

export function CharacterEarnings({ items }: { items: CharacterEarning[] }) {
  const [sort, setSort] = useState<Sort>("total");
  const sorted = useMemo(() => {
    const list = [...items];
    if (sort === "yesterday") list.sort((a, b) => b.yesterday - a.yesterday || b.total - a.total);
    else if (sort === "recent") list.sort((a, b) => b.lastDay.localeCompare(a.lastDay) || b.total - a.total);
    else if (sort === "chats") list.sort((a, b) => b.chats - a.chats);
    else list.sort((a, b) => b.total - a.total);
    return list;
  }, [items, sort]);

  if (!items.length) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        아직 정산된 대화 수익이 없어요. 다른 사용자가 내 캐릭터와 대화하면 다음 날 오전 9시에 적립돼요.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
        <SelectTrigger className="w-36 self-end" aria-label="정렬">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ul className="divide-y rounded-2xl border">
        {sorted.map((c) => (
          <li key={c.characterId} className="flex items-center gap-3 px-4 py-3">
            <Link href={`/character/${c.characterId}`} className="size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
              {c.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" className="size-full object-cover" />
              )}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                <span className="truncate">{c.name}</span>
                {c.isExclusive && <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[10px] font-semibold text-amber-300">드립 온리</span>}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">대화 {c.chats.toLocaleString()}회 · 최근 {c.lastDay}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
              <span className="text-sm font-semibold">
                {c.total.toLocaleString()}
                <span className="text-xs font-normal text-muted-foreground"> {STAR_NAME}</span>
              </span>
              {c.yesterday > 0 && <span className="text-[11px] font-medium text-emerald-400">어제 +{c.yesterday.toLocaleString()}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

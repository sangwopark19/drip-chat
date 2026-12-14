"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STAR_NAME } from "@/lib/config";
import type { CharacterEarning } from "@/lib/queries/creator";
import { cn } from "@/lib/utils";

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
      <p className="rounded-2xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
        아직 정산된 대화 수익이 없어요. 다른 사용자가 내 캐릭터와 대화하면 다음 날 오전 9시에 적립돼요.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {/* 목록 위 조용한 글자 선택 (내 캐릭터 정렬과 같은 모양) */}
      <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
        <SelectTrigger
          size="sm"
          className="-mt-2 gap-1 self-end border-transparent px-2 text-[13px] font-medium text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent dark:hover:bg-transparent"
          aria-label="정렬"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          {SORTS.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* 줄을 누르면 그 캐릭터의 통계로 간다 (어느 날 얼마나 대화했는지 이어서 본다). 삭제한 캐릭터는 통계가 없어 링크를 걸지 않는다 */}
      <ul className="-mx-2 flex flex-col">
        {sorted.map((c) => (
          <li key={c.characterId}>
            {c.deleted ? (
              <div className={ROW}>
                <EarningRow c={c} />
                {/* 링크 줄의 화살표 자리만큼 비워 금액 열을 맞춘다 */}
                <span aria-hidden className="hidden size-4 shrink-0 sm:block" />
              </div>
            ) : (
              <Link href={`/my/characters/${c.characterId}/stats`} prefetch={false} className={cn(ROW, "group transition-colors hover:bg-muted/50")}>
                <EarningRow c={c} />
                <ChevronRight aria-hidden className="hidden size-4 shrink-0 text-muted-foreground/60 group-hover:text-foreground sm:block" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const ROW = "flex items-center gap-3 rounded-2xl px-2 py-2.5";

function EarningRow({ c }: { c: CharacterEarning }) {
  return (
    <>
      <span className="aspect-[3/4] w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
        {c.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.imageUrl} alt="" loading="lazy" className={cn("size-full object-cover object-top", c.deleted && "opacity-50 grayscale")} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn("truncate font-serif text-sm font-bold tracking-tight sm:text-[15px]", c.deleted && "text-muted-foreground")}>{c.name}</span>
          {c.isExclusive && <span className="flex h-4 shrink-0 items-center rounded bg-violet-600 px-1 text-[10px] font-bold leading-none text-white">온리</span>}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {c.deleted && <span className="font-medium">삭제된 캐릭터 · </span>}
          대화 {c.chats.toLocaleString()}회 · <span className="inline-block">최근 {c.lastDay}</span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
        <span className="whitespace-nowrap font-serif text-[15px] font-bold">
          {c.total.toLocaleString()}
          <span className="ml-0.5 font-sans text-[11px] font-normal text-muted-foreground">{STAR_NAME}</span>
        </span>
        {c.yesterday > 0 && <span className="text-[11px] font-medium text-emerald-400">어제 +{c.yesterday.toLocaleString()}</span>}
      </span>
    </>
  );
}

"use client";

import { useTransition } from "react";
import Link from "next/link";
import { FileClock, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMyDraftSnapshot } from "@/app/(main)/my/characters/actions";
import { Button } from "@/components/ui/button";
import { relativeTime } from "@/lib/format";

export type DraftSnapshotRow = {
  id: string;
  name: string;
  characterId: string | null;
  characterStatus: string | null;
  revision: boolean;
  updatedAt: string;
};

/** 임시 저장 탭의 "임시 저장 내역" (character_drafts) */
export function DraftSnapshotList({ items }: { items: DraftSnapshotRow[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-1.5 text-base font-semibold">
            <FileClock className="size-4" /> 임시 저장 내역
          </h2>
          <p className="text-xs text-muted-foreground">임시 저장할 때마다 남는 기록이에요. 최대 50개, 저장한 날부터 1년 동안 보관해요.</p>
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{items.length} / 50</span>
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">아직 임시 저장 내역이 없어요.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/60">
          {items.map((item) => (
            <SnapshotRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SnapshotRow({ item }: { item: DraftSnapshotRow }) {
  const [pending, startTransition] = useTransition();
  const live = item.characterId && item.characterStatus && item.characterStatus !== "deleted";
  const href = live ? `/character/${item.characterId}/edit?draft=${item.id}` : `/character/new?draft=${item.id}`;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-sm font-medium">{item.name.trim() || "이름 없는 캐릭터"}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{relativeTime(item.updatedAt)}</span>
          {item.revision && <span className="rounded-full bg-sky-500/15 px-1.5 text-[10px] text-sky-400">수정 초안</span>}
          {item.characterStatus === "deleted" && <span className="rounded-full bg-zinc-500/20 px-1.5 text-[10px]">삭제된 캐릭터</span>}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary">
        <Link href={href} prefetch={false}>
          불러오기
        </Link>
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        disabled={pending}
        aria-label="임시 저장 내역 삭제"
        className="text-muted-foreground hover:text-destructive"
        onClick={() =>
          startTransition(async () => {
            const res = await deleteMyDraftSnapshot(item.id);
            if (!res.ok) toast.error(res.error);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
      </Button>
    </li>
  );
}

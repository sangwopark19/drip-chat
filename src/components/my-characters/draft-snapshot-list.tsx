"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Loader2, Trash2 } from "lucide-react";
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

/** 임시 저장 탭의 "임시 저장 내역" (character_drafts) 목록. 제목·설명 카드는 페이지(my/characters/page.tsx)가 둘러싼다 */
export function DraftSnapshotList({ items }: { items: DraftSnapshotRow[] }) {
  if (items.length === 0) {
    return <p className="rounded-2xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">아직 임시 저장 내역이 없어요.</p>;
  }
  return (
    <ul className="-my-2.5 flex flex-col divide-y divide-border/60">
      {items.map((item) => (
        <SnapshotRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

function SnapshotRow({ item }: { item: DraftSnapshotRow }) {
  const [pending, startTransition] = useTransition();
  const live = item.characterId && item.characterStatus && item.characterStatus !== "deleted";
  const href = live ? `/character/${item.characterId}/edit?draft=${item.id}` : `/character/new?draft=${item.id}`;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate font-serif text-sm font-bold tracking-tight">{item.name.trim() || "이름 없는 캐릭터"}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{relativeTime(item.updatedAt)}</span>
          {item.revision && <span className="font-medium text-sky-600 dark:text-sky-400">수정 초안</span>}
          {item.characterStatus === "deleted" && <span className="font-medium">삭제된 캐릭터</span>}
        </p>
      </div>
      <Button asChild size="sm" variant="outline" className="rounded-lg">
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

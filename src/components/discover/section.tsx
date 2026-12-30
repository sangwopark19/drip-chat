import type { ReactNode } from "react";
import Link from "next/link";
import { CharacterCardSkeleton } from "@/components/character/character-card";
import { CoverRow } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import type { CharacterCardData } from "@/lib/queries/characters";
import { popularWorks } from "@/lib/queries/discover-tabs";
import { getCurrentUser } from "@/lib/session";

/** 빈 화면. 한 줄과 버튼 하나만 둔다 */
export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-body font-semibold break-keep text-balance">{title}</p>
      {action}
    </div>
  );
}

/**
 * 작품 목록이 비었을 때. 한 줄과 버튼 하나 아래에 최근 7일 인기작을 이어 막다른 화면을 만들지 않는다.
 * works를 넘기면 인기작 대신 그 작품을 쓴다(비회원 태그 화면처럼 DB를 읽지 않아야 하는 자리).
 */
export async function EmptyWorks({ title, action, works }: {
  title: string;
  action?: { href: string; label: string };
  works?: { title: string; items: CharacterCardData[] };
}) {
  const row = works ?? { title: "지금 인기", items: await popularWorks(await getCurrentUser()) };
  return (
    <div className="flex flex-col gap-4">
      <EmptyState title={title} action={action && (
        <Button asChild size="lg"><Link href={action.href} prefetch={false}>{action.label}</Link></Button>
      )} />
      <CoverRow title={row.title} items={row.items} />
    </div>
  );
}

export function RowSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="h-6 w-40 animate-pulse rounded bg-muted" />
      <div className="poster-shelf">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="min-w-0">
            <CharacterCardSkeleton />
          </div>
        ))}
      </div>
    </div>
  );
}

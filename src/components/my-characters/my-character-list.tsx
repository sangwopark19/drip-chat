import Link from "next/link";
import { BarChart3, Crown, Download, Eye, Heart, ImagePlus, MessageCircle, Pencil, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { compactNumber, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyCharacterButton } from "./copy-character-button";
import { DeleteCharacterButton } from "./delete-character-button";
import { MY_CHARACTER_TABS, myCharactersHref, type MyCharacterSort, type MyCharacterTab } from "./options";
import { SortSelect } from "./sort-select";

export type MyCharacterItem = {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string;
  visibility: string;
  isAdult: boolean;
  isExclusive: boolean;
  reviewStatus: string;
  /** 공개 중인 캐릭터에 반영 전 수정 초안이 있다 */
  hasRevision: boolean;
  chatCount: number;
  likeCount: number;
  updatedAt: Date;
};

const REVIEW: Record<string, { label: string; className: string }> = {
  pending: { label: "심사 중", className: "bg-amber-500/15 text-amber-400" },
  rejected: { label: "반려됨", className: "bg-destructive/15 text-destructive" },
};

const VISIBILITY: Record<string, { label: string; className: string }> = {
  public: { label: "공개", className: "bg-emerald-500/15 text-emerald-400" },
  private: { label: "비공개", className: "bg-zinc-500/20 text-zinc-300" },
  link: { label: "링크 공개", className: "bg-sky-500/15 text-sky-400" },
};

export function MyCharacterTabs({
  tab,
  sort,
  counts,
}: {
  tab: MyCharacterTab;
  sort: MyCharacterSort;
  counts: Record<MyCharacterTab, number>;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <nav className="scrollbar-none -mx-1 flex min-w-0 gap-1 overflow-x-auto px-1" aria-label="캐릭터 분류">
        {MY_CHARACTER_TABS.map((t) => {
          const active = t.value === tab;
          return (
            <Link
              key={t.value}
              href={myCharactersHref(t.value, sort)}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-sm font-medium transition-colors",
                active
                  ? "border-transparent bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t.label}
              <span className={cn("text-xs tabular-nums", active ? "text-background/70" : "text-muted-foreground/70")}>
                {counts[t.value]}
              </span>
            </Link>
          );
        })}
      </nav>
      <SortSelect tab={tab} sort={sort} />
    </div>
  );
}

export function MyCharacterList({ items, tab }: { items: MyCharacterItem[]; tab: MyCharacterTab }) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <Sparkles className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{tab === "all" ? "아직 만든 캐릭터가 없어요" : "이 분류에 해당하는 캐릭터가 없어요"}</p>
          <p className="text-sm text-muted-foreground">상상 속 인물을 직접 만들고 다른 사람과 함께 대화해 보세요.</p>
        </div>
        <Button asChild className="bg-brand mt-1 rounded-xl px-4 font-semibold text-white">
          <Link href="/character/new">
            <Plus /> 캐릭터 만들기
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {items.map((c) => {
        const draft = c.status !== "published";
        const visibility = VISIBILITY[c.visibility];
        const review = !draft ? REVIEW[c.reviewStatus] : undefined;
        const assetHref = `/ai-image?${new URLSearchParams({
          from: "character-asset",
          characterId: c.id,
          returnTo: `/character/${c.id}/edit?tab=assets`,
        }).toString()}`;
        const name = c.name.trim() || "이름 없는 캐릭터";
        return (
          <li key={c.id} className="flex gap-4 rounded-2xl border border-border/70 bg-card p-3 sm:p-4">
            <Link
              href={`/character/${c.id}`}
              className="relative aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-24"
              prefetch={false}
            >
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center text-2xl font-bold text-muted-foreground">
                  {name.slice(0, 1)}
                </span>
              )}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {draft ? (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400">임시 저장</span>
                ) : (
                  visibility && (
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", visibility.className)}>
                      {visibility.label}
                    </span>
                  )
                )}
                {review && (
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", review.className)}>{review.label}</span>
                )}
                {!draft && c.hasRevision && (
                  <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-400">수정 초안</span>
                )}
                {c.isExclusive && (
                  <span className="flex items-center gap-0.5 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                    <Crown className="size-3" /> 아른 온리
                  </span>
                )}
                {c.isAdult && <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">19</span>}
              </div>
              <Link href={`/character/${c.id}`} className="truncate font-semibold hover:underline" prefetch={false}>
                {name}
              </Link>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <MessageCircle className="size-3.5" /> {compactNumber(c.chatCount)}
                </span>
                <span className="flex items-center gap-1">
                  <Heart className="size-3.5" /> {compactNumber(c.likeCount)}
                </span>
                <span>수정 {formatDate(c.updatedAt)}</span>
              </div>
              <div className="-ml-2 mt-auto flex flex-wrap items-center gap-0.5">
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/character/${c.id}`} prefetch={false}>
                    <Eye /> 보기
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/character/${c.id}/edit`} prefetch={false}>
                    <Pencil /> 수정
                  </Link>
                </Button>
                {!draft && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/my/characters/${c.id}/stats`} prefetch={false}>
                      <BarChart3 /> 통계
                    </Link>
                  </Button>
                )}
                <Button asChild variant="ghost" size="sm">
                  <Link href={assetHref} prefetch={false}>
                    <ImagePlus /> AI 에셋
                  </Link>
                </Button>
                <CopyCharacterButton id={c.id} />
                {/* 데이터 이동권: 설정·프롬프트·시작 상황·로어북을 파일로 내려받는다 (크리에이터 운영 정책 4절) */}
                <Button asChild variant="ghost" size="sm">
                  <a href={`/api/characters/${c.id}/export`} download>
                    <Download /> 내보내기
                  </a>
                </Button>
                <DeleteCharacterButton id={c.id} name={name} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

import Link from "next/link";
import { BarChart3, Heart, MessageCircle, Pencil } from "lucide-react";
import { PosterImage } from "@/components/character/poster-image";
import { Marks } from "@/components/home/home-sections";
import { TabScroller } from "@/components/layout/tab-scroller";
import { Button } from "@/components/ui/button";
import { compactNumber, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CharacterRowMenu } from "./character-row-menu";
import { MY_CHARACTER_TABS, myCharactersHref, workStatus, type MyCharacterSort, type MyCharacterTab } from "./options";
import { SortSelect } from "./sort-select";
import { WorkStatusLabel } from "./work-status";

/*
 * 내 작품 목록. 이름 아래에 상태 하나를 붙이고, 자주 쓰는 수정·통계만 줄에 버튼으로 둔다.
 * 보기·AI 에셋·복사·내보내기·삭제는 줄 끝 더보기(character-row-menu.tsx)에 있다.
 * 휴대폰은 이름·상태·숫자 아래에 버튼 줄을, 640px 이상은 버튼을 오른쪽에, 1024px 이상은 숫자도 열로 세운다.
 */

export type MyCharacterItem = {
  id: string;
  name: string;
  imageUrl: string | null;
  status: string;
  visibility: string;
  isAdult: boolean;
  isGame: boolean;
  isExclusive: boolean;
  reviewStatus: string;
  /** 제작자에게 보이는 심사 사유 (없으면 빈 글) */
  reviewNote: string;
  /** 공개 중인 작품에 반영 전 수정 초안이 있다 */
  hasRevision: boolean;
  chatCount: number;
  likeCount: number;
  updatedAt: Date;
};

/** 분류 밑줄 탭과 정렬. 휴대폰에서도 한 줄이고, 넘치는 분류는 옆으로 넘긴다 */
export function MyCharacterTabs({
  tab,
  sort,
  counts,
}: {
  tab: MyCharacterTab;
  sort: MyCharacterSort;
  counts: Record<MyCharacterTab, number>;
}) {
  // 반려된 작품이 없으면 그 분류는 보이지 않는다.
  const tabs = MY_CHARACTER_TABS.filter((t) => t.value !== "rejected" || counts.rejected > 0 || tab === "rejected");
  return (
    <div className="flex items-center gap-1 border-b">
      <TabScroller active={tab} className="-mb-px min-w-0 flex-1">
        <nav className="flex w-max gap-4 lg:gap-5" aria-label="작품 분류">
          {tabs.map((t, i) => {
            const active = t.value === tab;
            return (
              // 앞의 네 분류는 골라도 줄이 처음 자리에 머문다. TabScroller는 고른 탭의 offsetLeft로 옮기므로 기준 상자(relative)를 탭마다 준다.
              <div key={t.value} className={cn("shrink-0", i < 4 && "relative")}>
                <Link
                  href={myCharactersHref(t.value, sort)}
                  scroll={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 min-w-11 items-center justify-center border-b-2 text-sm transition-colors focus-visible:-outline-offset-2",
                    active ? "border-primary font-bold text-primary" : "border-transparent font-medium text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{t.label} <span className="text-label tabular-nums">{counts[t.value]}</span></span>
                </Link>
              </div>
            );
          })}
        </nav>
      </TabScroller>
      <SortSelect tab={tab} sort={sort} />
    </div>
  );
}

export function MyCharacterList({ items }: { items: MyCharacterItem[] }) {
  return (
    <ul className="divide-y divide-border border-b">
      {items.map((c) => (
        <CharacterRow key={c.id} c={c} />
      ))}
    </ul>
  );
}

function CharacterRow({ c }: { c: MyCharacterItem }) {
  const state = workStatus(c);
  const draft = state === "draft";
  const rejected = state === "rejected";
  const reason = rejected ? c.reviewNote.trim() : "";
  const name = c.name.trim() || "이름 없는 작품";
  const notes = [c.isGame && "채팅 게임", !draft && c.hasRevision && "수정 초안"].filter((note) => note !== false);
  const assetHref = `/ai-image?${new URLSearchParams({
    from: "character-asset",
    characterId: c.id,
    returnTo: `/character/${c.id}/edit?tab=assets`,
  }).toString()}`;

  return (
    <li
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-3",
        "sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4",
        "lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:gap-x-6",
      )}
    >
      <Link
        href={`/character/${c.id}`}
        prefetch={false}
        tabIndex={-1}
        aria-hidden
        className="relative row-span-2 aspect-[3/4] w-[76px] shrink-0 self-start overflow-hidden rounded-poster bg-muted sm:row-span-1 sm:w-20 sm:self-center"
      >
        <PosterImage src={c.imageUrl} />
      </Link>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            href={`/character/${c.id}`}
            prefetch={false}
            className="relative min-w-0 text-body font-bold after:absolute after:top-1/2 after:left-0 after:h-11 after:w-full after:min-w-11 after:-translate-y-1/2 hover:text-primary lg:text-name"
          >
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
          </Link>
          <Marks c={{ isOfficial: false, isExclusive: c.isExclusive, isAdult: c.isAdult }} />
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 text-label">
          <WorkStatusLabel status={state} />
          {notes.map((note) => <span key={note} className="text-muted-foreground">· {note}</span>)}
        </p>
        {reason && <p className="line-clamp-2 text-label text-foreground sm:line-clamp-1" title={reason}>{reason}</p>}
        {/* 1024px보다 좁으면 숫자를 상태 아래 한 줄로 둔다 */}
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-label tabular-nums text-muted-foreground lg:hidden">
          <Count icon={MessageCircle} label="대화" value={c.chatCount} />
          <Count icon={Heart} label="좋아요" value={c.likeCount} />
          <span>수정 {formatDate(c.updatedAt)}</span>
        </p>
      </div>

      <div className="hidden items-center text-sub tabular-nums text-muted-foreground lg:grid lg:grid-cols-[4.75rem_4.25rem_7.5rem]">
        <Count icon={MessageCircle} label="대화" value={c.chatCount} />
        <Count icon={Heart} label="좋아요" value={c.likeCount} />
        <span className="text-right">수정 {formatDate(c.updatedAt)}</span>
      </div>

      {/* 버튼 칸 폭을 고정해 줄마다 수정·통계·더보기 자리가 같게 한다 (임시 저장은 통계가 없다) */}
      <div className="col-start-2 mt-1.5 flex items-center gap-1.5 sm:col-start-auto sm:mt-0 sm:w-[14.5rem]">
        <Button asChild variant="outline" size="lg" className="px-4">
          <Link href={`/character/${c.id}/edit`} prefetch={false}>
            <Pencil aria-hidden /> {rejected ? "고치기" : "수정"}
          </Link>
        </Button>
        {!draft && (
          <Button asChild variant="outline" size="lg" className="px-4">
            <Link href={`/my/characters/${c.id}/stats`} prefetch={false}>
              <BarChart3 aria-hidden /> 통계
            </Link>
          </Button>
        )}
        <span className="ml-auto">
          <CharacterRowMenu id={c.id} name={name} assetHref={assetHref} />
        </span>
      </div>
    </li>
  );
}

function Count({ icon: Icon, label, value }: { icon: typeof Heart; label: string; value: number }) {
  return (
    <span className="flex items-center gap-1">
      <Icon aria-hidden className="size-3.5" />
      <span className="sr-only">{label}</span>
      {compactNumber(value)}
    </span>
  );
}

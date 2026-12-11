import { Fragment } from "react";
import Link from "next/link";
import { BarChart3, Heart, MessageCircle, Pencil, Plus, Sparkles } from "lucide-react";
import { CARD, Marks } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { compactNumber, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CharacterRowMenu } from "./character-row-menu";
import { MY_CHARACTER_TABS, myCharactersHref, type MyCharacterSort, type MyCharacterTab } from "./options";
import { SortSelect } from "./sort-select";
import { TabScroller } from "./tab-scroller";

/*
 * 내 캐릭터 목록. 흰 카드 하나에 작품을 한 줄씩 세우고(관리 줄), 자주 쓰는 수정·통계만 줄에 버튼으로 둔다.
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
  isExclusive: boolean;
  reviewStatus: string;
  /** 공개 중인 캐릭터에 반영 전 수정 초안이 있다 */
  hasRevision: boolean;
  chatCount: number;
  likeCount: number;
  updatedAt: Date;
};

/** 상태 글자 색. 칩 대신 글자색으로만 나눠 줄이 조용하게 보이게 한다 */
const TONE = {
  amber: "text-amber-600 dark:text-amber-400",
  green: "text-emerald-600 dark:text-emerald-400",
  sky: "text-sky-600 dark:text-sky-400",
  muted: "text-muted-foreground",
  red: "text-destructive",
} as const;

const REVIEW: Record<string, { label: string; tone: keyof typeof TONE }> = {
  pending: { label: "심사 중", tone: "amber" },
  rejected: { label: "반려됨", tone: "red" },
};

const VISIBILITY: Record<string, { label: string; tone: keyof typeof TONE }> = {
  public: { label: "공개", tone: "green" },
  private: { label: "비공개", tone: "muted" },
  link: { label: "링크 공개", tone: "sky" },
};

/** 분류 밑줄 탭과 정렬. 휴대폰은 탭 줄 아래에 정렬을, 640px 이상은 한 줄에 둔다 */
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
    <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:gap-4 sm:border-b sm:border-border/70">
      <div className="min-w-0 border-b border-border/70 sm:flex-1 sm:border-b-0">
        <TabScroller active={tab} className="-mb-px">
          <nav className="flex w-max gap-5" aria-label="캐릭터 분류">
            {MY_CHARACTER_TABS.map((t) => {
              const active = t.value === tab;
              return (
                <Link
                  key={t.value}
                  href={myCharactersHref(t.value, sort)}
                  scroll={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 shrink-0 items-center gap-1 border-b-2 text-sm transition-colors",
                    active ? "border-primary font-semibold text-foreground" : "border-transparent font-medium text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  <span className={cn("text-xs tabular-nums", active ? "text-primary" : "text-muted-foreground/70")}>{counts[t.value]}</span>
                </Link>
              );
            })}
          </nav>
        </TabScroller>
      </div>
      <div className="flex justify-end sm:pb-1.5">
        <SortSelect tab={tab} sort={sort} />
      </div>
    </div>
  );
}

export function MyCharacterList({ items, tab }: { items: MyCharacterItem[]; tab: MyCharacterTab }) {
  if (items.length === 0) {
    return (
      <div className={cn("flex flex-col items-center gap-3 rounded-3xl px-6 py-16 text-center", CARD)}>
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <Sparkles className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-serif text-base font-bold tracking-tight">{tab === "all" ? "아직 만든 캐릭터가 없어요" : "이 분류에 해당하는 캐릭터가 없어요"}</p>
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
    <ul className={cn("divide-y divide-border/60 overflow-hidden rounded-3xl", CARD)}>
      {items.map((c) => (
        <CharacterRow key={c.id} c={c} />
      ))}
    </ul>
  );
}

function CharacterRow({ c }: { c: MyCharacterItem }) {
  const draft = c.status !== "published";
  const name = c.name.trim() || "이름 없는 캐릭터";
  const visibility = VISIBILITY[c.visibility];
  const review = !draft ? REVIEW[c.reviewStatus] : undefined;
  const status = [
    draft ? { label: "임시 저장", tone: "amber" as const } : visibility,
    review,
    !draft && c.hasRevision ? { label: "수정 초안", tone: "sky" as const } : undefined,
  ].filter((s) => s !== undefined);
  const assetHref = `/ai-image?${new URLSearchParams({
    from: "character-asset",
    characterId: c.id,
    returnTo: `/character/${c.id}/edit?tab=assets`,
  }).toString()}`;

  return (
    <li
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 px-4 py-3.5",
        "sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4 sm:px-5",
        "lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:gap-x-6 lg:px-6",
      )}
    >
      <Link
        href={`/character/${c.id}`}
        prefetch={false}
        tabIndex={-1}
        aria-hidden
        className="row-span-2 aspect-[3/4] w-12 shrink-0 self-start overflow-hidden rounded-lg bg-muted sm:row-span-1 sm:self-center"
      >
        {c.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover object-top" />
        ) : (
          <span className="flex size-full items-center justify-center font-serif text-lg font-bold text-muted-foreground">{name.slice(0, 1)}</span>
        )}
      </Link>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            href={`/character/${c.id}`}
            prefetch={false}
            className="truncate font-serif text-[15px] font-bold tracking-tight hover:underline lg:text-base"
          >
            {name}
          </Link>
          <Marks c={{ isOfficial: false, isExclusive: c.isExclusive, isAdult: c.isAdult }} />
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-medium">
          {status.map((s, i) => (
            <Fragment key={s.label}>
              {i > 0 && (
                <span aria-hidden className="text-muted-foreground/50">
                  ·
                </span>
              )}
              <span className={cn("flex items-center gap-1", TONE[s.tone])}>
                {i === 0 && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
                {s.label}
              </span>
            </Fragment>
          ))}
        </p>
        {/* 1024px보다 좁으면 숫자를 상태 아래 한 줄로 둔다 */}
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs tabular-nums text-muted-foreground lg:hidden">
          <Count icon={MessageCircle} label="대화" value={c.chatCount} />
          <Count icon={Heart} label="좋아요" value={c.likeCount} />
          <span>수정 {formatDate(c.updatedAt)}</span>
        </p>
      </div>

      <div className="hidden items-center text-[13px] tabular-nums text-muted-foreground lg:grid lg:grid-cols-[4.75rem_4.25rem_7.5rem]">
        <Count icon={MessageCircle} label="대화" value={c.chatCount} />
        <Count icon={Heart} label="좋아요" value={c.likeCount} />
        <span className="text-right">수정 {formatDate(c.updatedAt)}</span>
      </div>

      {/* 버튼 칸 폭을 고정해 줄마다 수정·통계·더보기 자리가 같게 한다 (임시 저장은 통계가 없다) */}
      <div className="col-start-2 mt-2.5 flex items-center gap-1.5 sm:col-start-auto sm:mt-0 sm:w-[10.75rem]">
        <Button asChild variant="outline" size="sm" className="rounded-lg">
          <Link href={`/character/${c.id}/edit`} prefetch={false}>
            <Pencil /> 수정
          </Link>
        </Button>
        {!draft && (
          <Button asChild variant="outline" size="sm" className="rounded-lg">
            <Link href={`/my/characters/${c.id}/stats`} prefetch={false}>
              <BarChart3 /> 통계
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

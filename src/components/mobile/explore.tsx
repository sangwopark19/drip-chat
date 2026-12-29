import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, ChevronRight, Images, MessageCircle, Search, SlidersHorizontal, X } from "lucide-react";
import {
  MARK_A_PATH,
  MARK_ARC_PATH,
  MARK_COLORS,
  MARK_VIEWBOX,
  WORDMARK_PATH,
  WORDMARK_VIEWBOX,
} from "@/components/brand/logo-paths";
import { PosterSummary } from "@/components/home/poster-summary";
import { cn } from "@/lib/utils";

export type Work = {
  workId: string;
  version: number;
  title: string;
  coverId?: string;
  gallery?: string[];
  creator?: string;
  rank?: number;
  tags?: string[];
  blurb?: string;
  description?: string;
  scenes: { key: string; label: string; preview?: string }[];
};
type Props = {
  items: Work[];
  guest: boolean;
  modern: boolean;
  ranking: boolean;
  start: (w: Work, key: string) => Promise<void>;
  community: (w: Work) => void;
  login: () => void;
  state: (detail: boolean, ranking: boolean) => void;
  registerBack: (fn: () => void) => void;
};
const tabs = ["홈", "태그", "랭킹"] as const;
type Tab = (typeof tabs)[number];
function Brand() {
  return (
    <span className="inline-flex items-end gap-1.5" aria-label="아른">
      <svg aria-hidden viewBox={MARK_VIEWBOX} className="size-5">
        <path d={MARK_A_PATH} fillRule="evenodd" fill={MARK_COLORS.a} />
        <path d={MARK_ARC_PATH} fill={MARK_COLORS.arc} />
      </svg>
      <svg aria-hidden viewBox={WORDMARK_VIEWBOX} className="h-4 w-auto" fill="currentColor">
        <path d={WORDMARK_PATH} fillRule="evenodd" />
      </svg>
    </span>
  );
}

function Artwork({ work, id = work.coverId, full = false }: { work: Work; id?: string; full?: boolean }) {
  const [source, set] = useState<{ id: string; url: string }>();
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const read = (window as Window & { readCover?: (path: string, signal: AbortSignal) => Promise<Blob> }).readCover;
    if (!id || !holder.current || !read) return;
    const abort = new AbortController();
    let url: string | undefined;
    const load = () =>
      read("/works/" + work.workId + "/cover/" + id, abort.signal)
        .then((blob) => {
          if (abort.signal.aborted) return;
          url = URL.createObjectURL(blob);
          set({ id, url });
        })
        .catch(() => {});
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          watch.disconnect();
          void load();
        }
      },
      { rootMargin: "320px" },
    );
    watch.observe(holder.current);
    return () => {
      watch.disconnect();
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [work.workId, id]);
  return (
    <span ref={holder} className="absolute inset-0 grid place-items-center overflow-hidden">
      {/* 앱에서 보호 파일을 세션별 blob URL로만 받는다. */}
      {source && source.id === id ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={cn("absolute inset-0 size-full", full ? "object-contain" : "object-cover")}
          alt={work.title + " 표지"}
          src={source.url}
        />
      ) : (
        <span className="grid size-full place-items-center bg-accent p-4 text-center font-serif text-xl font-bold text-primary">
          {work.title}
        </span>
      )}
    </span>
  );
}

export function WorkDetail({
  work: w,
  close,
  start,
  guest,
  community,
  resume,
}: Pick<Props, "guest" | "start" | "community"> & { work: Work; close: () => void; resume?: boolean }) {
  const [current, select] = useState(0);
  const [index, show] = useState(0);
  const [busy, lock] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = w.gallery?.length ? w.gallery : w.coverId ? [w.coverId] : [];
  const scene = w.scenes[current];
  return (
    <section className="mx-auto w-full max-w-2xl pb-24">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-2">
        <button aria-label="뒤로 가기" className="grid size-11 place-items-center" onClick={close}>
          <ArrowLeft size={20} />
        </button>
        <h1 className="flex-1 font-semibold">작품 상세</h1>
        <button className="flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold" onClick={() => community(w)}>
          <MessageCircle size={18} />
          댓글과 팔로우
        </button>
      </header>
      <div className="space-y-4 px-[18px] py-5">
        <div className="flex items-center gap-[18px]">
          <button
            className="relative aspect-[3/4] w-2/5 shrink-0 overflow-hidden rounded-xl bg-muted"
            disabled={!gallery.length}
            aria-label={w.title + " 이미지 크게 보기"}
            onClick={() => dialog.current?.showModal()}
          >
            <Artwork work={w} />
            {gallery.length > 1 && (
              <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs text-white">
                <Images size={13} />
                {gallery.length}
              </span>
            )}
          </button>
          <div className="min-w-0 space-y-3 text-sm">
            <h2 className="text-2xl font-bold tracking-tight wrap-anywhere">{w.title}</h2>
            {w.creator && <p className="text-muted-foreground">{w.creator}</p>}
            <p className="line-clamp-3 leading-6">{w.blurb || w.description}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {w.tags?.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
        <section className="space-y-3 border-t pt-5">
          <h3 className="text-lg font-bold">시작 설정</h3>
          {w.scenes.map((s, i) => (
            <button
              type="button"
              key={s.key}
              aria-pressed={current === i}
              onClick={() => select(i)}
              className={cn(
                "flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left",
                current === i ? "border-primary bg-accent" : "border-border",
              )}
            >
              <span
                className={cn(
                  "size-4 shrink-0 rounded-full border",
                  current === i ? "border-primary bg-primary ring-2 ring-inset ring-background" : "border-input",
                )}
              />
              <span className="min-w-0">
                <span className={cn("block font-bold", current === i && "text-primary")}>{s.label}</span>
                {s.preview && <span className="mt-1 block truncate text-xs text-muted-foreground">{s.preview}</span>}
              </span>
            </button>
          ))}
          {scene?.preview && (
            <p className="whitespace-pre-line text-[15px] leading-7 text-muted-foreground">{scene.preview}</p>
          )}
        </section>
        <section className="space-y-3 border-t pt-5">
          <h3 className="text-lg font-bold">작품 소개</h3>
          <p className="whitespace-pre-wrap text-[15px] leading-7 wrap-anywhere">{w.description}</p>
        </section>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-2xl border-t bg-background px-[18px] py-3">
        <button
          className="min-h-12 w-full rounded-lg bg-primary font-bold text-white disabled:opacity-50"
          disabled={busy || (!resume && !scene)}
          onClick={async () => {
            if (resume) return close();
            lock(true);
            try {
              await start(w, scene.key);
            } finally {
              lock(false);
            }
          }}
        >
          {resume
            ? "대화로 돌아가기"
            : busy
              ? "열고 있어요…"
              : !scene
                ? "지금은 시작할 수 없어요"
                : guest
                  ? "로그인하고 대화하기"
                  : "대화 시작하기"}
        </button>
      </div>
      <dialog ref={dialog} className="w-full" aria-label="공개 이미지">
        <div className="flex items-center justify-between">
          <strong>{w.title}</strong>
          <button aria-label="닫기" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <div className="relative h-[52dvh]">
          <Artwork work={w} id={gallery[index]} full />
        </div>
        {gallery.length > 1 && (
          <div className="mt-2 flex items-center justify-between">
            <button onClick={() => show((index + gallery.length - 1) % gallery.length)}>이전</button>
            {index + 1} / {gallery.length}
            <button onClick={() => show((index + 1) % gallery.length)}>다음</button>
          </div>
        )}
      </dialog>
    </section>
  );
}

function Explore(props: Props) {
  const { items, guest, modern, ranking, state, registerBack } = props;
  const [tab, choose] = useState<Tab>(ranking ? "랭킹" : "홈");
  const [query, setQuery] = useState("");
  const [search, searching] = useState(false);
  const [filter, filterBy] = useState("");
  const [selected, open] = useState<Work>();
  const [featured, feature] = useState(0);
  const previous = useRef(0);
  const tags = [...new Set(items.flatMap((w) => w.tags ?? []))];
  const matches = items.filter(
    (w) =>
      (!filter || w.tags?.includes(filter)) &&
      [w.title, w.creator, ...(w.tags ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().replace(/^#/, "").toLowerCase()),
  );
  if (tab === "랭킹") matches.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const featuredWork = items[featured];
  function change(t: Tab) {
    choose(t);
    filterBy("");
    searching(false);
    setQuery("");
    scrollTo(0, 0);
  }
  function visit(w: Work) {
    previous.current = scrollY;
    open(w);
    scrollTo(0, 0);
  }
  function close() {
    open(undefined);
    requestAnimationFrame(() => scrollTo(0, previous.current));
  }
  useEffect(() => {
    state(!!selected, tab === "랭킹");
  }, [selected, tab, state]);
  useEffect(() => {
    registerBack(() => {
      const dialog = document.querySelector("dialog[open]");
      if (dialog instanceof HTMLDialogElement) dialog.close();
      else if (selected) close();
      else change("홈");
    });
  }, [registerBack, selected]);
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div hidden={!!selected} className="mx-auto max-w-3xl px-[18px] pb-8">
        {modern && (
          <header className="flex h-14 items-center gap-3">
            <button className="mr-auto flex h-11 items-center" onClick={() => change("홈")}>
              <Brand />
            </button>
            <button
              aria-label="검색"
              className="grid size-11 place-items-center"
              onClick={() => {
                searching(!search);
                setQuery("");
              }}
            >
              <Search size={20} />
            </button>
            {guest && (
              <button className="h-11 text-sm font-semibold" onClick={props.login}>
                로그인
              </button>
            )}
          </header>
        )}
        <nav className="flex h-11 items-center gap-5" aria-label="캐릭터 탐색">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => change(t)}
              className={cn(
                "h-full border-b-2 font-bold",
                tab === t ? "border-foreground" : "border-transparent text-muted-foreground",
              )}
            >
              {t}
            </button>
          ))}
          <button
            aria-label="태그로 찾기"
            className="ml-auto grid size-11 place-items-center"
            onClick={() => change(tab === "태그" ? "홈" : "태그")}
          >
            <SlidersHorizontal size={19} />
          </button>
        </nav>
        {(search || !modern) && (
          <label className="my-3 flex h-11 items-center gap-2 rounded-full bg-muted px-4">
            <Search size={18} />
            <input
              aria-label="작품 찾기"
              placeholder="작품, 제작자, 태그 검색"
              type="search"
              autoFocus={search}
              className="min-w-0 flex-1 bg-transparent outline-none"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
        {tab === "홈" && featuredWork && !query && !filter && (
          <div className="relative mt-3 overflow-hidden rounded-2xl bg-[#271323] text-white">
            <button
              className="relative flex min-h-[90px] w-full items-center px-4 text-left"
              onClick={() => visit(featuredWork)}
            >
              <span className="absolute inset-y-0 right-0 w-[48%] [&_img]:object-[50%_22%]">
                <Artwork work={featuredWork} />
              </span>
              <span className="absolute inset-0 bg-linear-to-r from-[#211020] from-25% via-[#211020]/85 via-52% to-transparent" />
              <span className="relative w-[64%] space-y-1">
                <span className="block text-xs font-semibold text-pink-200">오늘의 이야기</span>
                <strong className="line-clamp-1 text-[17px] tracking-tight">{featuredWork.title}</strong>
                <span className="line-clamp-1 text-xs">{featuredWork.blurb || featuredWork.description}</span>
              </span>
            </button>
            {items.length > 1 && (
              <button
                className="absolute right-1 bottom-1 flex h-10 items-end p-1"
                aria-label="다음 작품 보기"
                onClick={() => feature((featured + 1) % items.length)}
              >
                <span className="flex items-center rounded-full bg-black/65 px-2 py-1 text-xs">
                  {featured + 1} / {items.length}
                  <ChevronRight size={13} />
                </span>
              </button>
            )}
          </div>
        )}
        {tags.length > 0 && (
          <nav
            aria-label="작품 필터"
            className={cn("my-3 flex gap-2", tab === "태그" ? "flex-wrap" : "overflow-x-auto [scrollbar-width:none]")}
          >
            {["", ...tags].map((tag) => (
              <button
                key={tag}
                aria-pressed={filter === tag}
                onClick={() => filterBy(tag === filter ? "" : tag)}
                className={cn(
                  "min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold",
                  filter === tag ? "border-foreground bg-foreground text-background" : "text-muted-foreground",
                )}
              >
                {tag || "전체"}
              </button>
            ))}
          </nav>
        )}
        {tab === "랭킹" && (
          <h1 className="my-4 font-bold">
            인기 캐릭터 <span className="text-xs font-normal text-muted-foreground">누적 대화 순</span>
          </h1>
        )}
        <section aria-label="작품 목록" className="mt-3 grid grid-cols-2 gap-x-2.5 gap-y-6 sm:grid-cols-3">
          {matches.map((w) => (
            <article className="min-w-0" key={w.workId}>
              <button
                aria-label={w.title + " 상세 보기"}
                className="group block w-full text-left"
                onClick={() => visit(w)}
              >
                <PosterSummary
                  title={w.title}
                  rank={tab === "랭킹" ? w.rank : undefined}
                  blurb={w.blurb || w.description}
                >
                  <Artwork work={w} />
                </PosterSummary>
              </button>
              <div className="mt-1 flex gap-1">
                {w.tags?.slice(0, 2).map((t) => (
                  <button
                    key={t}
                    className="h-8 min-w-0 text-xs"
                    onClick={() => {
                      filterBy(t);
                      scrollTo(0, 0);
                    }}
                  >
                    <span className="block truncate rounded bg-muted px-1.5 py-0.5">#{t}</span>
                  </button>
                ))}
              </div>
              <p className="truncate text-xs leading-5 text-muted-foreground">{w.creator}</p>
            </article>
          ))}
        </section>
        {!matches.length && (
          <div className="space-y-4 py-20 text-center">
            <p>{items.length ? "조건에 맞는 작품이 없어요." : "공개된 작품이 아직 없어요."}</p>
            {!!items.length && (
              <button className="h-11 font-semibold text-primary" onClick={() => change("홈")}>
                전체 작품 보기
              </button>
            )}
          </div>
        )}
      </div>
      {selected && <WorkDetail {...props} work={selected} close={close} />}
    </div>
  );
}
export function openExplore(element: HTMLElement, props: Props, signal: AbortSignal) {
  element.dataset.surface = "explore";
  const root = createRoot(element);
  signal.addEventListener("abort", () => root.unmount(), { once: true });
  root.render(<Explore {...props} />);
}

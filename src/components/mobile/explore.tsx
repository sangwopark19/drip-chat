import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Bell, ChevronDown, ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import {
  MARK_A_PATH,
  MARK_ARC_PATH,
  MARK_COLORS,
  MARK_VIEWBOX,
  WORDMARK_PATH,
  WORDMARK_VIEWBOX,
} from "@/components/brand/logo-paths";
import { CharacterIntro } from "@/components/character/character-intro";
import { WorkLead } from "@/components/character/work-lead";
import { STORY_LINK, StoryReply, StoryScene } from "@/components/chat/story";
import { AvatarImg } from "@/components/common/avatar-img";
import { PosterSummary } from "@/components/home/poster-summary";
import { cardLine } from "@/lib/character-intro";
import { segmentReply } from "@/lib/chat-segments";
import { storyPieces } from "@/lib/chat-story";
import { pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";

type Scene = { key: string; label: string; preview?: string; situation?: string; firstMessage?: string; speaker?: string;
  /** 이 회원이 대화 중인 장면. 1이 가장 최근 방이다. */
  talking?: number };
export type Work = {
  workId: string;
  version: number;
  title: string;
  coverId?: string | null;
  gallery?: string[];
  creator?: string;
  rank?: number;
  tags?: string[];
  pairing?: string;
  blurb?: string;
  description?: string;
  quote?: string;
  official?: boolean;
  exclusive?: boolean;
  publishedAt?: string;
  scenes: Scene[];
};
type Props = {
  items: Work[];
  guest: boolean;
  modern: boolean;
  ranking: boolean;
  /** 고른 장면의 대화방을 연다. fresh면 대화 중이어도 새 방을 만든다. 방이 열렸으면 true. */
  start: (w: Work, key: string, fresh?: boolean) => Promise<boolean | void>;
  community: (w: Work) => void;
  login: () => void;
  /** 머리의 종 버튼이 여는 네이티브 알림함. 종 버튼을 아는 앱의 회원에게만 온다. */
  inbox?: () => void;
  /** nested: 검색이나 태그처럼 뒤로 가기로 홈에 돌아올 화면 */
  state: (detail: boolean, ranking: boolean, nested: boolean) => void;
  registerBack: (fn: () => void) => void;
  /** 하단 탭을 눌렀을 때 화면을 다시 만들지 않고 그 목록의 맨 위로 보낸다. */
  registerLand?: (fn: (ranking: boolean) => void) => void;
  reload?: () => Promise<Work[]>;
};
const tabs = ["홈", "태그", "랭킹"] as const;
type Tab = (typeof tabs)[number];
const PAGE = 12;
const MAX_TAGS = 5;
// 아래 셋은 웹과 같다: 신작 기준(NEW_CHARACTER_DAYS), 가로 줄의 작품 수(HOME_PICK_SIZE)와 줄을 만드는 최소 수(HOME_SECTION_MIN_ITEMS).
const NEW_DAYS = 30;
const ROW = 10;
const ROW_MIN = 3;
const PRESS = "transition-opacity active:opacity-70";
/** 화면에서 가장 중요한 버튼 하나. 웹 Button의 size="cta"와 같은 모양이다. */
const CTA = cn("inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary px-[1.375rem] text-body font-bold text-primary-foreground disabled:opacity-50", PRESS);
/** 화면 끝까지 이어 옆으로 넘기는 줄 */
const BLEED = "scrollbar-none -mx-[var(--catalog-gutter)] flex gap-2 overflow-x-auto px-[var(--catalog-gutter)]";

/** 기기의 뒤로 가기. 창이 겹쳐 있으면 나중에 연 맨 위 창부터 닫는다. */
export function closeTopDialog() {
  const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
  dialog?.close();
  return !!dialog;
}
function Mark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={MARK_VIEWBOX} className={className}>
      <path d={MARK_A_PATH} fillRule="evenodd" fill={MARK_COLORS.a} />
      <path d={MARK_ARC_PATH} fill={MARK_COLORS.arc} />
    </svg>
  );
}

/** 카드와 큰 표지의 이야기 한 줄. 한 줄 소개를 비운 작품의 blurb는 소개 앞부분이라, 그때는 소개에서 읽을 만한 줄을 고른다. */
function lineOf(w: Work) {
  const text = (w.description ?? "").trim(), blurb = (w.blurb ?? "").trim();
  const size = Math.min(text.length, blurb.length);
  return cardLine({ name: w.title, tagline: size && text.slice(0, size) === blurb.slice(0, size) ? "" : blurb, description: text });
}

/** 웹처럼 가장 최근에 대화한 장면을 먼저 고른다. */
function sceneOf(w: Work) {
  const last = Math.min(...w.scenes.map((s) => s.talking ?? Infinity));
  return Math.max(0, w.scenes.findIndex((s) => s.talking === last));
}

type Held = { users: number; abort: AbortController; url?: string; ready: Promise<string> };
const held = new Map<string, Held>();
/** 같은 표지가 큰 표지·가로 줄·격자·상세에 함께 나오므로 보이는 동안은 한 번만 받는다. 쓰는 자리가 없어지면 바로 버린다. */
function holdCover(path: string) {
  let cover = held.get(path);
  if (!cover) {
    const read = (window as Window & { readCover?: (path: string, signal: AbortSignal) => Promise<Blob> }).readCover;
    if (!read) return;
    const made: Held = { users: 0, abort: new AbortController(), ready: Promise.resolve("") };
    made.ready = read(path, made.abort.signal).then((blob) => {
      made.abort.signal.throwIfAborted();
      return made.url = URL.createObjectURL(blob);
    });
    made.ready.catch(() => { if (held.get(path) === made) held.delete(path); });
    held.set(path, cover = made);
  }
  cover.users++;
  return cover;
}
function dropCover(path: string, cover: Held) {
  if (--cover.users) return;
  cover.abort.abort();
  if (cover.url) URL.revokeObjectURL(cover.url);
  if (held.get(path) === cover) held.delete(path);
}

/** 보호된 표지를 세션별 blob URL로 받는다. 화면 가까이 온 것만 읽는다. eager는 옆으로 넘기면 곧 보일 표지다. */
function useCover(work: Work, id?: string | null, eager = false) {
  const [cover, set] = useState<{ id: string; url?: string }>();
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!id || !holder.current) return;
    const path = "/works/" + work.workId + "/cover/" + id;
    let mine: Held | undefined, gone = false;
    const load = () => {
      mine = holdCover(path);
      mine?.ready.then((url) => { if (!gone) set({ id, url }); }, () => { if (!gone) set({ id }); });
    };
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          watch.disconnect();
          load();
        }
      },
      { rootMargin: "320px" },
    );
    if (eager) load();
    else watch.observe(holder.current);
    return () => {
      gone = true;
      watch.disconnect();
      if (mine) dropCover(path, mine);
    };
  }, [work.workId, id, eager]);
  const current = cover?.id === id ? cover : undefined;
  return { holder, url: current?.url, waiting: !!id && !current };
}

function Artwork({ work, id = work.coverId, full = false, eager }: { work: Work; id?: string | null; full?: boolean; eager?: boolean }) {
  const { holder, url, waiting } = useCover(work, id, eager);
  return (
    <span ref={holder} className="absolute inset-0 grid place-items-center overflow-hidden">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={cn("absolute inset-0 size-full", full ? "object-contain" : "object-cover object-top")}
          alt={work.title + " 표지"}
          src={url}
        />
      ) : waiting ? (
        <span aria-hidden className="size-full animate-pulse bg-muted motion-reduce:animate-none" />
      ) : (
        <Mark className="w-1/3 max-w-16" />
      )}
    </span>
  );
}

/** 웹 ui/chip.tsx와 같은 고르는 알약. 보이는 높이는 36px, 누름 자리는 44px이다. */
function Chip({ on, press, expanded, children }: { on?: boolean; press: () => void; expanded?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={expanded === undefined ? !!on : undefined} aria-expanded={expanded} onClick={press}
      className="group/chip inline-flex min-h-11 max-w-full shrink-0 items-center rounded-full outline-none">
      <span className={cn("flex h-9 min-w-0 items-center gap-1 rounded-full border border-border px-[0.9375rem] text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors group-focus-visible/chip:outline-2 group-focus-visible/chip:outline-offset-2 group-focus-visible/chip:outline-primary",
        on && "border-foreground bg-foreground text-background")}>
        {children}
      </span>
    </button>
  );
}

/** 묶음 제목. 오른쪽에는 그 묶음을 모두 보는 길을 둔다. */
function Head({ title, link = "전체보기", press }: { title: string; link?: string; press?: () => void }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <h2 className="min-w-0 text-title font-bold">{title}</h2>
      {press && <button type="button" onClick={press} aria-label={link === "전체보기" ? `${title} 전체보기` : undefined}
        className="min-h-11 min-w-11 shrink-0 text-right text-sub text-subtle">{link}</button>}
    </div>
  );
}

/** 작품 카드. 순위 숫자는 표지 왼쪽 위에 흰 글자로 얹는다. */
function Card({ work, rank, visit }: { work: Work; rank?: number; visit: (w: Work) => void }) {
  return (
    <button type="button" aria-label={(rank ? `${rank}위 ` : "") + work.title + " 상세 보기"} className={cn("block min-w-0 text-left", PRESS)} onClick={() => visit(work)}>
      <PosterSummary title={work.title} pairing={work.pairing} line={lineOf(work)}>
        <Artwork work={work} />
        {rank && (
          <span className="absolute top-1 left-2.5 text-[2.5rem] leading-none font-extrabold text-white italic tabular-nums [text-shadow:0_2px_14px_rgb(0_0_0/0.7),0_0_3px_rgb(0_0_0/0.55)]">{rank}</span>
        )}
      </PosterSummary>
    </button>
  );
}

function Shelf({ title, works, ranked, all, visit }: { title: string; works: Work[]; ranked?: boolean; all?: () => void; visit: (w: Work) => void }) {
  return (
    <section aria-label={title} className="min-w-0">
      <Head title={title} press={all} />
      <div className="poster-shelf items-start">
        {works.map((w, i) => <Card key={w.workId} work={w} rank={ranked ? i + 1 : undefined} visit={visit} />)}
      </div>
    </section>
  );
}

/** 작품 격자. paged는 열두 편씩 더 연다. 고른 조건이 바뀌면 key를 바꿔 처음부터 센다. */
function Grid({ works, visit, ranked, paged }: { works: Work[]; visit: (w: Work) => void; ranked?: boolean; paged?: boolean }) {
  const [pages, more] = useState(1);
  const size = paged ? pages * PAGE : works.length;
  return (
    <>
      <section aria-label="작품 목록" className="poster-grid items-start">
        {works.slice(0, size).map((w, i) => <Card key={w.workId} work={w} rank={ranked ? i + 1 : undefined} visit={visit} />)}
      </section>
      {works.length > size && (
        <div className="mt-6 flex justify-center">
          <button type="button" className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-5 text-sm font-semibold", PRESS)} onClick={() => more(pages + 1)}>
            작품 더보기 <ChevronDown aria-hidden className="size-4" />
          </button>
        </div>
      )}
    </>
  );
}

/** 빈 화면. 한 줄과 버튼 하나만 둔다. */
function Nothing({ children, link, press }: { children: ReactNode; link?: string; press?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-body font-semibold break-keep text-balance [overflow-wrap:anywhere]">{children}</p>
      {press && <button type="button" className={cn("min-h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground", PRESS)} onClick={press}>{link}</button>}
    </div>
  );
}

/**
 * 홈의 큰 표지. 화면 끝까지 채운 그림이 아래에서 바탕색으로 녹고, 옆으로 넘기거나 점을 눌러 다음 작품을 본다.
 * 낮은 화면에서는 버튼이 하단 메뉴에 가리지 않게 표지를 줄인다. 비회원이 버튼을 누르면 start가 로그인으로 보낸다.
 */
function Hero({ works, visit, start }: { works: Work[]; visit: (w: Work) => void; start: Props["start"] }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, move] = useState(0);
  const [busy, lock] = useState("");
  async function begin(w: Work) {
    const scene = w.scenes[sceneOf(w)];
    if (!scene) return visit(w);
    lock(w.workId);
    try {
      await start(w, scene.key);
    } finally {
      lock("");
    }
  }
  function go(i: number) {
    const el = track.current;
    el?.scrollTo({ left: i * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  return (
    <section aria-label="오늘의 작품" className="-mx-[var(--catalog-gutter)]">
      <div ref={track} className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => move(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
        {works.map((w, i) => {
          const line = lineOf(w) || (w.quote && `“${w.quote}”`);
          const kicker = [pairingBadges(w.pairing ?? "").join("·"), ...(w.tags ?? []).filter((tag) => !GENRE.test(tag)).slice(0, 2)].filter(Boolean).join(" · ");
          return (
            <article key={w.workId} className="relative isolate aspect-[5/6] max-h-[max(20rem,min(34rem,calc(100svh-9.5rem-var(--app-nav))))] w-full shrink-0 snap-start snap-always overflow-hidden">
              <button type="button" aria-label={w.title + " 작품 보기"} className="absolute inset-0 bg-muted focus-visible:-outline-offset-4" onClick={() => visit(w)}>
                <Artwork work={w} eager={i <= at + 1} />
              </button>
              <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--background)_42%,color-mix(in_srgb,var(--background)_88%,transparent)_54%,transparent_76%)]" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 px-[var(--catalog-gutter)] pt-5 pb-2">
                {kicker && <p className="max-w-full truncate text-label font-bold tracking-[.02em] text-muted-foreground">{kicker}</p>}
                <h2 className="line-clamp-2 text-display font-bold text-balance [overflow-wrap:anywhere]">{w.title}</h2>
                {line && <p className="line-clamp-2 font-serif text-quote font-medium [overflow-wrap:anywhere]">{line}</p>}
                <button type="button" aria-label={w.title + " 바로 대화하기"} disabled={!!busy} className={cn(CTA, "pointer-events-auto mt-1.5")} onClick={() => begin(w)}>
                  {busy === w.workId && <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />}
                  바로 대화하기
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {works.length > 1 && (
        <div className="-mt-1 -mb-3.5 flex justify-center">
          {works.map((w, i) => (
            <button key={w.workId} type="button" aria-label={w.title + " 보기"} aria-current={i === at ? "true" : undefined} onClick={() => go(i)}
              className="group grid size-11 place-items-center focus-visible:-outline-offset-2">
              <span className="h-1.5 w-1.5 rounded-full bg-input transition-[width] group-aria-[current]:w-[18px] group-aria-[current]:bg-primary" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** 넘치는지 실제 높이로 잰다. 글자 수로는 화면 폭에 따른 줄바꿈을 알 수 없다. */
function useClipped<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  const [clipped, set] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => set(el.scrollHeight - el.clientHeight > 4);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [open]);
  return { ref, clipped };
}

/** 첫 장면의 상황과 첫 대사. 대화방과 같은 부품으로 그린다. 접으면 상황 네 줄과 첫 말풍선까지 보인다. */
function FirstScene({ work, scene }: { work: Work; scene: Scene }) {
  const [open, setOpen] = useState(false);
  const { ref, clipped } = useClipped<HTMLDivElement>(open);
  const { holder, url } = useCover(work, work.coverId);
  // 상황을 따로 받지 못한 장면도 목록이 준 앞부분은 읽을 수 있게 한다.
  const situation = scene.situation || (scene.firstMessage ? "" : scene.preview);
  const lead = useMemo(() => (situation && segmentReply(situation, { source: "situation" })) || [], [situation]);
  const opening = useMemo(() => (scene.firstMessage && segmentReply(scene.firstMessage, { source: "opening" })) || [], [scene.firstMessage]);
  const character = { name: scene.speaker || work.title, imageUrl: url };
  const more = storyPieces(opening).length > 1 || clipped;
  const toggle = () => setOpen(!open);
  if (!lead.length && !opening.length) return null;
  return (
    <div className="relative flex min-w-0 flex-col gap-3.5">
      <span ref={holder} aria-hidden className="absolute" />
      {/* 펼치는 버튼이 있을 때만 그 누름 자리만큼 당긴다. */}
      <div className="empty:hidden [&:not(:has(button))_p]:mb-0">
        <StoryScene segments={lead} character={character} more={more} open={open} onToggle={toggle} className="-mb-2" />
      </div>
      {!!opening.length && (
        <div ref={ref} className={cn(!open && "max-h-[26rem] overflow-hidden", !open && clipped && "[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]")}>
          <StoryReply brief={!open} source="opening" segments={opening} character={character} />
        </div>
      )}
      {!lead.length && (more || open) && (
        <button type="button" aria-expanded={open} onClick={toggle} className={cn(STORY_LINK, "self-start")}>{open ? "접기" : "더 읽기"}</button>
      )}
    </div>
  );
}

/** 태그. 접으면 두 줄까지 보인다. */
function Tags({ tags }: { tags: string[] }) {
  const [open, setOpen] = useState(false);
  const { ref, clipped } = useClipped<HTMLDivElement>(open);
  if (!tags.length) return null;
  return (
    <div className="flex flex-col items-start text-sub text-subtle">
      <div ref={ref} className={cn("flex max-w-full flex-wrap gap-x-3", !open && "max-h-16 overflow-hidden")}>
        {tags.map((tag) => <span key={tag} className="inline-flex min-h-8 max-w-full items-center [overflow-wrap:anywhere]">#{tag}</span>)}
      </div>
      {(clipped || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={STORY_LINK}>{open ? "태그 접기" : "태그 더 보기"}</button>
      )}
    </div>
  );
}

/** 웹 작품 상세와 같은 순서: 화면 폭 표지, 이름과 소개, 그림 줄, 첫 장면, 소개, 태그, 제작자, 댓글, 다른 캐릭터 */
export function WorkDetail({
  work: w,
  close,
  start,
  guest,
  community,
  resume,
  related = [],
  visit,
}: Pick<Props, "guest" | "start" | "community"> & {
  work: Work;
  close: () => void;
  resume?: boolean;
  related?: Work[];
  visit?: (w: Work) => void;
}) {
  const [current, select] = useState(() => sceneOf(w));
  const [index, show] = useState(0);
  const [busy, lock] = useState(false);
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = w.gallery?.length ? w.gallery : w.coverId ? [w.coverId] : [];
  const scene = w.scenes[current];
  const restart = !resume && !!scene?.talking;
  async function begin(fresh?: boolean) {
    lock(true);
    try {
      await start(w, scene.key, fresh);
    } finally {
      lock(false);
    }
  }
  const badge = "inline-flex min-h-6 items-center rounded-md px-2 text-label font-bold";
  const plain = "bg-foreground/[0.14] text-foreground";
  return (
    <section aria-label="작품 상세" className="mx-auto w-full max-w-2xl px-[var(--catalog-gutter)] pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <div className={cn("relative -mx-[var(--catalog-gutter)] overflow-hidden bg-muted", gallery.length ? "aspect-[3/4] max-h-[78svh]" : "h-52")}>
        {gallery.length ? (
          <button type="button" className="absolute inset-0 focus-visible:-outline-offset-4" aria-label={w.title + " 이미지 크게 보기"}
            onClick={() => { dialog.current?.showModal(); dialog.current?.focus(); }}>
            <Artwork work={w} id={gallery[index]} eager />
          </button>
        ) : <span className="absolute inset-0 grid place-items-center"><Mark className="size-16" /></span>}
        {!!gallery.length && <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.38),transparent_18%)]" />}
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--background),color-mix(in_srgb,var(--background)_62%,transparent)_9%,transparent_24%)]" />
        <button type="button" aria-label="뒤로 가기" onClick={close}
          className={cn("absolute top-[max(0.375rem,env(safe-area-inset-top))] left-2 grid size-11 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm", PRESS)}>
          <ChevronLeft aria-hidden className="size-6" />
        </button>
      </div>
      <article className="relative -mt-[1.875rem]">
        <p className="flex min-w-0 flex-wrap items-center gap-1.5">
          {pairingBadges(w.pairing ?? "").map((label) => <span key={label} className={cn(badge, "bg-primary text-primary-foreground")}>{label}</span>)}
          <span className={cn(badge, plain)}>전체 이용가</span>
          {w.official && <span className={cn(badge, plain)}>공식</span>}
          {w.exclusive && <span className={cn(badge, "bg-violet-600 text-white")}>아른 온리</span>}
        </p>
        <h1 className="mt-1.5 min-w-0 text-display font-bold [overflow-wrap:anywhere]">{w.title}</h1>
        <WorkLead name={w.title} tagline={lineOf(w)} quote={w.quote ?? null} className="mt-1.5" />
        {gallery.length > 1 && (
          <div role="group" aria-label="공개 이미지" className={cn(BLEED, "mt-3 py-0.5")}>
            {gallery.map((id, i) => (
              <button key={id} type="button" aria-pressed={i === index} aria-label={`${i + 1}번째 이미지 보기`} onClick={() => show(i)}
                className={cn("relative h-[4.5rem] w-[3.375rem] shrink-0 overflow-hidden rounded-lg bg-muted", i === index ? "ring-2 ring-primary" : "opacity-60")}>
                <Artwork work={w} id={id} />
              </button>
            ))}
          </div>
        )}
        <div className="mt-7 flex min-w-0 flex-col gap-8">
          {scene ? (
            <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-3.5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 id={heading} className="text-title font-bold">첫 장면</h2>
                {w.scenes.length === 1 && <p className="min-w-0 text-sub [overflow-wrap:anywhere] text-subtle">{scene.label}</p>}
              </div>
              {w.scenes.length > 1 && (
                <div role="group" aria-label="시작 설정" className={BLEED}>
                  {w.scenes.map((s, i) => (
                    <Chip key={s.key} on={i === current} press={() => select(i)}>
                      <span className="max-w-60 truncate">{s.label}</span>
                      {!!s.talking && <span className="text-label font-medium">· 대화 중</span>}
                    </Chip>
                  ))}
                </div>
              )}
              <FirstScene key={scene.key} work={w} scene={scene} />
            </section>
          ) : (
            <p className="rounded-card bg-muted/50 p-4 text-sm">아직 시작 상황이 없어 대화할 수 없어요.</p>
          )}
          <div className="flex min-w-0 flex-col gap-4">
            <CharacterIntro title="소개" name={w.title} description={w.description ?? ""} />
            <Tags tags={w.tags ?? []} />
            {w.creator && (
              <button type="button" className={cn("flex min-h-11 w-full min-w-0 items-center gap-2.5 text-left text-sm", PRESS)} onClick={() => community(w)}>
                <AvatarImg name={w.creator} className="size-9" />
                <span className="min-w-0 flex-1 truncate font-semibold">{w.creator}</span>
                <span className="shrink-0 text-sub text-subtle">팔로우</span>
                <ChevronRight aria-hidden className="-ml-1.5 size-4 shrink-0 text-subtle" />
              </button>
            )}
          </div>
          <button type="button" className={cn("flex min-h-11 w-full items-center justify-between gap-2 text-left", PRESS)} onClick={() => community(w)}>
            <span className="text-title font-bold">{w.creator ? "댓글" : "댓글·팔로우"}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle" />
          </button>
          {visit && related.length > 0 && <Shelf title="함께 보면 좋은 캐릭터" works={related} visit={visit} />}
        </div>
      </article>
      {/* 버튼 수가 바뀌면 줄을 새로 만든다. 대화방에 가려진 동안 바뀐 줄을 iOS 웹뷰가 다 칠하지 않아 버튼 사이에 이전 버튼 색이 남는다. */}
      <div key={restart ? "two" : "one"} className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-2xl gap-2 border-t bg-background/95 px-[var(--catalog-gutter)] pt-2.5 pb-[max(env(safe-area-inset-bottom),0.625rem)] backdrop-blur">
        {restart && (
          <button type="button" className={cn("min-h-12 shrink-0 rounded-full border border-input px-5 text-body font-bold disabled:opacity-50", PRESS)} disabled={busy} onClick={() => begin(true)}>
            새로 시작
          </button>
        )}
        <button type="button" className={cn(CTA, "min-w-0 flex-1")} disabled={busy || (!resume && !scene)} onClick={() => resume ? close() : begin()}>
          {busy && <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />}
          {resume ? "대화로 돌아가기" : !scene ? "지금은 시작할 수 없어요" : guest ? "로그인하고 대화하기" : scene.talking ? "이어서 대화하기" : "대화 시작하기"}
        </button>
      </div>
      <dialog ref={dialog} data-ui tabIndex={-1} aria-label="공개 이미지">
        <div className="flex min-w-0 items-center justify-between gap-2 py-1.5">
          <strong className="min-w-0 truncate">{w.title}</strong>
          <button aria-label="닫기" className="-mr-3 grid size-11 shrink-0 place-items-center" onClick={() => dialog.current?.close()}>
            <X size={22} />
          </button>
        </div>
        <div className="relative h-[52dvh] overflow-hidden rounded-lg bg-muted">
          <Artwork work={w} id={gallery[index]} full />
        </div>
        {gallery.length > 1 && (
          <>
            <div className="mt-2 flex items-center justify-center gap-3">
              <button aria-label="이전 이미지" className="grid size-11 place-items-center" onClick={() => show((index + gallery.length - 1) % gallery.length)}>
                <ChevronLeft />
              </button>
              <span aria-live="polite" className="text-muted-foreground tabular-nums">{index + 1} / {gallery.length}</span>
              <button aria-label="다음 이미지" className="grid size-11 place-items-center" onClick={() => show((index + 1) % gallery.length)}>
                <ChevronRight />
              </button>
            </div>
            <div className="-mx-1 mt-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
              {gallery.map((id, i) => (
                <button key={id} aria-pressed={i === index} aria-label={`${i + 1}번째 이미지 보기`} onClick={() => show(i)}
                  className={cn("relative h-16 w-12 shrink-0 overflow-hidden rounded-md bg-muted", i === index && "ring-2 ring-primary ring-offset-2 ring-offset-background")}>
                  <Artwork work={w} id={id} />
                </button>
              ))}
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

const GENRE = /^(?:bl|hl|gl)$/i;
type Filter = { id: string; title: string; match: (w: Work) => boolean };
function filtersOf(items: Work[], tags: string[], now: number) {
  const filters: Filter[] = [
    { id: "only", title: "아른 온리", match: (w) => !!w.exclusive },
    { id: "new", title: "신작", match: (w) => !!w.publishedAt && now - Date.parse(w.publishedAt) < NEW_DAYS * 86_400_000 },
    ...(["BL", "HL", "GL"] as const).map((label) => ({
      id: label, title: label, match: (w: Work) => pairingBadges(w.pairing ?? "").includes(label),
    })),
    ...tags.slice(0, 8).filter((tag) => !GENRE.test(tag)).map((tag) => ({
      id: "#" + tag, title: tag, match: (w: Work) => !!w.tags?.includes(tag),
    })),
  ];
  return {
    fresh: items.filter(filters[1].match).slice(0, ROW),
    // 전체와 다르지 않은 묶음은 고를 이유가 없다.
    filters: filters.filter((f) => { const n = items.filter(f.match).length; return n > 0 && n < items.length; }),
  };
}

function Explore(props: Props) {
  const { guest, modern, ranking, inbox, state, registerBack, registerLand, reload } = props;
  const [items, setItems] = useState(props.items);
  const [tab, choose] = useState<Tab>(ranking ? "랭킹" : "홈");
  const [query, setQuery] = useState("");
  const [search, searching] = useState(false);
  const [filter, pickFilter] = useState("");
  const [picked, pickTags] = useState<string[]>([]);
  const [pairing, pickPairing] = useState("");
  const [stack, setStack] = useState<Work[]>([]);
  const [now] = useState(() => Date.now());
  // 상세를 겹쳐 열어도 각 화면의 보던 자리로 돌아온다.
  const places = useRef<number[]>([]);
  const selected = stack.at(-1);
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tag of items.flatMap((w) => w.tags ?? [])) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
  }, [items]);
  const ranks = useMemo(() => [...items].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)), [items]);
  const { filters, fresh } = useMemo(() => filtersOf(items, tags, now), [items, tags, now]);
  const featured = ranks.filter((w) => w.coverId).slice(0, 5);
  const popular = ranks.slice(0, ROW);
  const key = query.trim().replace(/^#/, "").toLowerCase();
  const found = key ? items.filter((w) => [w.title, w.creator, ...(w.tags ?? [])].join(" ").toLowerCase().includes(key)) : [];
  const match = filters.find((f) => f.id === filter)?.match;
  // 바로 위 '새로 온 작품'과 같은 표지가 이어지지 않게, 그 줄에 있는 작품은 모든 작품의 끝에 둔다.
  const all = fresh.length >= ROW_MIN ? [...items.filter((w) => !fresh.includes(w)), ...fresh] : items;
  const tagged = ranks.filter((w) => picked.every((tag) => w.tags?.includes(tag)));
  const genres = (["BL", "HL", "GL"] as const).filter((g) => items.some((w) => pairingBadges(w.pairing ?? "").includes(g)));
  const ranked = ranks.filter((w) => !pairing || pairingBadges(w.pairing ?? "").includes(pairing as "BL"));
  const related = selected
    ? items
        .filter((w) => w.workId !== selected.workId)
        .map((w) => ({ w, score: (w.creator && w.creator === selected.creator ? 2 : 0) + (w.tags ?? []).filter((t) => selected.tags?.includes(t)).length }))
        .sort((a, b) => b.score - a.score || (a.w.rank ?? 0) - (b.w.rank ?? 0))
        .slice(0, 8)
        .map(({ w }) => w)
    : [];
  function change(next: Tab, tag?: string) {
    choose(next);
    pickFilter("");
    pickPairing("");
    pickTags(tag ? [tag] : []);
    searching(false);
    setQuery("");
    scrollTo(0, 0);
  }
  function visit(w: Work) {
    places.current.push(scrollY);
    setStack((now) => [...now, w]);
    scrollTo(0, 0);
  }
  // 목록을 다시 받기 전에도 방금 연 장면을 '대화 중'으로 보인다.
  async function start(w: Work, sceneKey: string, fresh?: boolean) {
    if (!await props.start(w, sceneKey, fresh)) return;
    const mark = (list: Work[]) => list.map((x) => x.workId !== w.workId ? x
      : { ...x, scenes: x.scenes.map((s) => s.key === sceneKey ? { ...s, talking: 1 } : s.talking ? { ...s, talking: s.talking + 1 } : s) });
    setItems(mark);
    setStack(mark);
  }
  function close() {
    const place = places.current.pop() ?? 0;
    setStack((now) => now.slice(0, -1));
    requestAnimationFrame(() => scrollTo(0, place));
  }
  useEffect(() => {
    // 하단 메뉴에 랭킹이 없는 새 앱에서는 랭킹도 홈 안쪽 화면이라, 기기의 뒤로 가기를 여기서 받아 홈으로 돌아간다.
    const inner = tab === "태그" || (tab === "랭킹" && document.documentElement.dataset.shell === "2");
    state(!!selected, tab === "랭킹", !!selected || search || inner);
  }, [selected, search, tab, state]);
  useEffect(() => {
    registerBack(() => {
      if (closeTopDialog()) return;
      if (selected) close();
      else if (search) {
        searching(false);
        setQuery("");
      } else change("홈");
    });
  }, [registerBack, selected, search]);
  useEffect(() => {
    registerLand?.((rank) => {
      for (const dialog of document.querySelectorAll("dialog")) dialog.close();
      places.current = [];
      setStack([]);
      change(rank ? "랭킹" : "홈");
      void reload?.().then(setItems, () => {});
    });
  }, [registerLand, reload]);
  const toggle = (tag: string) =>
    pickTags(picked.includes(tag) ? picked.filter((x) => x !== tag) : [...picked, tag].slice(-MAX_TAGS));
  const looking = search || !!key;
  const popularShelf = popular.length >= ROW_MIN && <Shelf title="지금 인기" works={popular} ranked visit={visit} all={() => change("랭킹")} />;
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div hidden={!!selected} className="mx-auto max-w-3xl px-[var(--catalog-gutter)] pb-[calc(2rem+var(--app-nav))]">
        {modern && (
          <header className="flex h-[var(--header-height)] items-center gap-1">
            <button type="button" aria-label="아른 홈" className="mr-auto flex min-h-11 items-center gap-[7px]" onClick={() => change("홈")}>
              <Mark className="size-[26px]" />
              <svg aria-hidden viewBox={WORDMARK_VIEWBOX} className="h-[15px] w-auto" fill="currentColor">
                <path d={WORDMARK_PATH} fillRule="evenodd" />
              </svg>
            </button>
            <div className={cn("flex items-center", guest ? "-mr-1" : "-mr-[0.6875rem]")}>
              <button type="button" aria-label={search ? "검색 닫기" : "검색"} className="grid size-11 shrink-0 place-items-center rounded-full"
                onClick={() => {
                  searching(!search);
                  setQuery("");
                }}
              >
                {search ? <X className="size-[22px]" strokeWidth={1.9} /> : <Search className="size-[22px]" strokeWidth={1.9} />}
              </button>
              {inbox && (
                <button type="button" aria-label="알림" className="grid size-11 shrink-0 place-items-center rounded-full" onClick={inbox}>
                  <Bell className="size-[22px]" strokeWidth={1.9} />
                </button>
              )}
              {guest && (
                <button type="button" className="flex min-h-11 items-center rounded-full px-1" onClick={props.login}>
                  <span className="flex h-9 items-center rounded-full bg-muted px-3.5 text-sub font-bold whitespace-nowrap">로그인</span>
                </button>
              )}
            </div>
          </header>
        )}
        {(search || !modern) && (
          <label className="relative mb-3 block">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-subtle" />
            <input
              aria-label="작품 찾기"
              placeholder="작품, 제작자, 태그 검색"
              type="search"
              autoFocus={search}
              enterKeyHint="search"
              className="h-12 w-full rounded-full border border-input bg-card pr-11 pl-10 text-base outline-none placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary/25 [&::-webkit-search-cancel-button]:hidden"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            {query && (
              <button type="button" aria-label="검색어 지우기" className="absolute top-0.5 right-0.5 grid size-11 place-items-center rounded-full text-muted-foreground" onClick={() => setQuery("")}>
                <X className="size-[18px]" />
              </button>
            )}
          </label>
        )}
        {looking ? (
          !key ? (
            <div className="flex flex-col gap-6">
              <h1 className="sr-only">검색</h1>
              {popularShelf}
              {tags.length > 0 && (
                <section aria-label="인기 태그">
                  <Head title="인기 태그" />
                  <div className="flex flex-wrap gap-x-2">
                    {tags.slice(0, 24).map((tag) => <Chip key={tag} press={() => change("태그", tag)}><span className="truncate">#{tag}</span></Chip>)}
                  </div>
                </section>
              )}
            </div>
          ) : found.length ? (
            <>
              <h1 className="mb-2 text-sub text-muted-foreground">검색 결과 {found.length}</h1>
              <Grid works={found} visit={visit} />
            </>
          ) : (
            <>
              <h1 className="sr-only">검색 결과</h1>
              <Nothing link="태그로 찾기" press={() => change("태그")}>찾는 작품이 없어요</Nothing>
              {popularShelf}
            </>
          )
        ) : (
          <>
            <nav className="flex gap-2 border-b" aria-label="캐릭터 탐색">
              {tabs.map((t) => (
                <button key={t} type="button" aria-pressed={tab === t} onClick={() => change(t)}
                  className={cn("relative flex h-11 min-w-11 shrink-0 items-center justify-center px-1.5 text-body font-semibold text-muted-foreground",
                    tab === t && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-primary")}>
                  {t}
                </button>
              ))}
            </nav>
            <h1 className="sr-only">{tab === "태그" ? "태그로 찾기" : tab}</h1>
            {!items.length && <Nothing>공개된 작품이 아직 없어요</Nothing>}
            {tab === "홈" && items.length > 0 && (
              <>
                {filters.length > 0 && (
                  <div role="group" aria-label="작품 필터" className={cn(BLEED, "py-1")}>
                    {[{ id: "", title: "전체" }, ...filters].map(({ id, title }) => (
                      <Chip key={id} on={filter === id} press={() => pickFilter(id)}>{title}</Chip>
                    ))}
                  </div>
                )}
                {match ? <div className="pt-1"><Grid key={filter} works={items.filter(match)} visit={visit} paged /></div> : (
                  <div className="flex flex-col gap-[1.875rem] pt-1">
                    {featured.length > 0 && <Hero works={featured} visit={visit} start={start} />}
                    {popularShelf}
                    {fresh.length >= ROW_MIN && <Shelf title="새로 온 작품" works={fresh} visit={visit}
                      all={filters.some((f) => f.id === "new") ? () => { pickFilter("new"); scrollTo(0, 0); } : undefined} />}
                    <section aria-label="모든 작품" className="min-w-0">
                      <Head title="모든 작품" link="태그로 찾기" press={() => change("태그")} />
                      <Grid works={all} visit={visit} paged />
                    </section>
                  </div>
                )}
                <p className="mt-10 border-t pt-7 text-center font-serif text-sm font-medium text-subtle">자꾸 아른거린다면, 아른</p>
              </>
            )}
            {tab === "랭킹" && items.length > 0 && (
              <>
                {genres.length > 1 && (
                  <div role="group" aria-label="관계 장르" className={cn(BLEED, "py-1")}>
                    {["", ...genres].map((g) => <Chip key={g} on={pairing === g} press={() => pickPairing(g)}>{g || "전체"}</Chip>)}
                  </div>
                )}
                <div className="pt-1"><Grid works={ranked} visit={visit} ranked /></div>
              </>
            )}
            {tab === "태그" && items.length > 0 && (tags.length ? (
              <>
                <TagPicker tags={tags} picked={picked} toggle={toggle} clear={() => pickTags([])} />
                {tagged.length ? <div className="pt-1"><Grid key={picked.join()} works={tagged} visit={visit} paged /></div>
                  : <><Nothing link="태그 모두 해제" press={() => pickTags([])}>고른 태그를 모두 가진 작품이 없어요</Nothing>{popularShelf}</>}
              </>
            ) : <Nothing>아직 태그가 없어요</Nothing>)}
          </>
        )}
      </div>
      {selected && <WorkDetail key={selected.workId + stack.length} {...props} start={start} work={selected} close={close} related={related} visit={visit} />}
    </div>
  );
}

/** 한 줄에는 고른 태그와 많이 쓰인 태그만 두고, 나머지는 '모든 태그'를 눌렀을 때 펼친다. 고르는 동안 펼친 상태를 지킨다. */
function TagPicker({ tags, picked, toggle, clear }: { tags: string[]; picked: string[]; toggle: (tag: string) => void; clear: () => void }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const chip = (tag: string) => {
    const on = picked.includes(tag);
    return (
      <Chip key={tag} on={on} press={() => { toggle(tag); row.current?.scrollTo({ left: 0 }); }}>
        <span className="truncate">#{tag}</span>{on && <X aria-hidden className="-mr-1 size-3.5 shrink-0" />}
      </Chip>
    );
  };
  return (
    <>
      <div ref={row} role="group" aria-label="태그" className={cn(BLEED, "py-1")}>
        <Chip expanded={open} press={() => setOpen(!open)}>
          모든 태그<ChevronDown aria-hidden className={cn("-mr-1 size-4 transition-transform", open && "rotate-180")} />
        </Chip>
        {picked.map(chip)}
        {picked.length > 1 && <Chip press={clear}>모두 해제</Chip>}
        {tags.filter((tag) => !picked.includes(tag)).slice(0, 12).map(chip)}
      </div>
      {open && (
        <section aria-label="모든 태그" className="mb-2 rounded-card border bg-card px-4 py-2">
          <div className="flex flex-wrap gap-x-2">{tags.map(chip)}</div>
        </section>
      )}
    </>
  );
}

export function openExplore(element: HTMLElement, props: Props, signal: AbortSignal) {
  element.dataset.surface = "explore";
  const root = createRoot(element);
  signal.addEventListener("abort", () => root.unmount(), { once: true });
  root.render(<Explore {...props} />);
}

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ChevronDown, ChevronLeft, ChevronRight, Images, Loader2, MessageCircle, Search, X } from "lucide-react";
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
import { ReplyContent } from "@/components/chat/reply-content";
import { PosterSummary } from "@/components/home/poster-summary";
import { segmentReply } from "@/lib/chat-segments";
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
// 웹의 신작 기준(NEW_CHARACTER_DAYS)과 같다.
const NEW_DAYS = 30;
const CHIP = "flex h-[38px] items-center rounded-full border px-3 text-sm font-semibold";
const PRESS = "transition-opacity active:opacity-70";

/** 기기의 뒤로 가기. 창이 겹쳐 있으면 나중에 연 맨 위 창부터 닫는다. */
export function closeTopDialog() {
  const dialog = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
  dialog?.close();
  return !!dialog;
}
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

/** 보호된 표지를 세션별 blob URL로 받는다. 화면 가까이 온 것만 읽는다. */
function useCover(work: Work, id?: string | null) {
  const [cover, set] = useState<{ id: string; url?: string }>();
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
        .catch(() => {
          if (!abort.signal.aborted) set({ id });
        });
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
  const current = cover?.id === id ? cover : undefined;
  return { holder, url: current?.url, waiting: !!id && !current };
}

function Artwork({ work, id = work.coverId, full = false }: { work: Work; id?: string | null; full?: boolean }) {
  const { holder, url, waiting } = useCover(work, id);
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
        <span className="grid size-full place-items-center bg-accent p-4 text-center font-serif text-xl font-bold text-primary">
          {work.title}
        </span>
      )}
    </span>
  );
}

/** 첫 장면: 대화방과 같은 말풍선으로 보이고, 길면 접어 둔다. */
function FirstScene({ work, scene }: { work: Work; scene: Scene }) {
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const { holder, url } = useCover(work);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight - el.clientHeight > 4);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const parts = [["situation", scene.situation], ["opening", scene.firstMessage]] as const;
  if (!parts.some(([, text]) => text)) return null;
  const character = { name: scene.speaker || work.title, imageUrl: url };
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="flex min-w-0 items-baseline gap-2 text-base font-bold tracking-tight">
        <span className="truncate">{scene.label}</span>
        <span className="shrink-0 text-xs font-medium text-muted-foreground">첫 장면</span>
      </h2>
      <div className="relative rounded-2xl border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]">
        <span ref={holder} aria-hidden className="absolute" />
        <div ref={body} className={cn("flex flex-col gap-3 p-4 text-sm", !open && "max-h-[18rem] overflow-hidden")}>
          {parts.map(([source, text]) => text && (
            <ReplyContent key={source} source={source} segments={segmentReply(text, { source }) ?? []} character={character}
              textClassName="leading-relaxed" />
          ))}
        </div>
        {!open && long && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-2xl bg-gradient-to-t from-card to-transparent" />
        )}
      </div>
      {(long || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-h-11 items-center gap-1 self-center rounded-lg px-2 text-sm font-medium text-muted-foreground">
          {open ? "접기" : "전체 보기"}
          <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
        </button>
      )}
    </section>
  );
}

/** 웹 작품 상세와 같은 순서: 표지와 이름, 대표 대사, 시작 설정, 첫 장면, 소개, 다른 캐릭터 */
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
  // 웹처럼 가장 최근에 대화한 장면을 먼저 고른다.
  const [current, select] = useState(() => {
    const last = Math.min(...w.scenes.map((s) => s.talking ?? Infinity));
    return Math.max(0, w.scenes.findIndex((s) => s.talking === last));
  });
  const [index, show] = useState(0);
  const [busy, lock] = useState(false);
  const [allTags, showTags] = useState(false);
  const name = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const gallery = w.gallery?.length ? w.gallery : w.coverId ? [w.coverId] : [];
  const scene = w.scenes[current];
  const tags = w.tags ?? [];
  async function begin(fresh?: boolean) {
    lock(true);
    try {
      await start(w, scene.key, fresh);
    } finally {
      lock(false);
    }
  }
  const badge = "rounded-md px-1.5 py-0.5 text-xs font-semibold";
  return (
    <section className="mx-auto w-full max-w-2xl pb-28">
      <header className="sticky top-0 z-10 flex h-[54px] items-center gap-1 border-b bg-background/95 px-2 backdrop-blur">
        <button aria-label="뒤로 가기" className="grid size-11 place-items-center" onClick={close}>
          <ChevronLeft size={22} />
        </button>
        <h1 className="flex-1 font-bold">작품 상세</h1>
        <button aria-label="댓글과 팔로우" className="flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold" onClick={() => community(w)}>
          <MessageCircle size={18} />
          댓글·팔로우
        </button>
      </header>
      <article className="px-[18px] pt-[22px]">
        <div className="grid grid-cols-[min(40%,210px)_minmax(0,1fr)] gap-x-[18px]">
          <button
            className="relative col-start-1 row-span-3 row-start-1 aspect-[3/4] w-full self-center overflow-hidden rounded-xl bg-muted"
            disabled={!gallery.length}
            aria-label={w.title + " 이미지 크게 보기"}
            onClick={() => { dialog.current?.showModal(); dialog.current?.focus(); }}
          >
            <Artwork work={w} />
            {gallery.length > 1 && (
              <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-xs text-white">
                <Images size={13} />
                {gallery.length}
              </span>
            )}
          </button>
          <div className="col-start-2 min-w-0 self-end">
            <h2 className="font-serif text-[25px] leading-tight font-bold tracking-tight wrap-anywhere">{w.title}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              {pairingBadges(w.pairing ?? "").map((label) => <span key={label}>{label}</span>)}
              <span>전체 이용가</span>
              {w.official && <span className={cn(badge, "bg-secondary text-secondary-foreground")}>공식</span>}
              {w.exclusive && <span className={cn(badge, "bg-violet-600 text-white")}>아른 온리</span>}
            </p>
          </div>
          <div className="col-start-2 min-w-0">
            {w.creator && (
              <button className="flex min-h-10 max-w-full items-center gap-1 text-sm text-muted-foreground" onClick={() => community(w)}>
                <span className="truncate">{w.creator}</span>
                <ChevronRight className="size-4 shrink-0" />
              </button>
            )}
          </div>
          <WorkLead name={w.title} tagline={w.blurb ?? ""} description={w.description} quote={w.quote ?? null} />
        </div>
        {tags.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            {(allTags ? tags : tags.slice(0, 4)).map((tag) => (
              <span key={tag} className="inline-flex min-h-8 items-center">#{tag}</span>
            ))}
            {tags.length > 4 && (
              <button className="min-h-8 font-medium text-primary" onClick={() => showTags(!allTags)}>
                {allTags ? "태그 접기" : `태그 +${tags.length - 4}`}
              </button>
            )}
          </p>
        )}
        {scene ? (
          <section className="mt-5 min-w-0 space-y-3 border-t pt-4" aria-labelledby={name}>
            <h2 id={name} className="text-lg font-bold tracking-tight">시작 설정</h2>
            <div role="radiogroup" aria-labelledby={name} className="grid min-w-0 grid-cols-1 gap-2">
              {w.scenes.map((s, i) => (
                <label
                  key={s.key}
                  className={cn(
                    "flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-2.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                    current === i && "border-primary bg-primary/[0.07]",
                  )}
                >
                  <input type="radio" name={name} checked={current === i} onChange={() => select(i)} className="size-4 shrink-0 accent-primary" />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-semibold", current === i && "text-primary")}>{s.label}</span>
                    {s.preview && (
                      <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{s.preview.split(/[.。\n]/, 1)[0]}</span>
                    )}
                  </span>
                  {s.talking && <span className="shrink-0 text-xs font-semibold text-primary">대화 중</span>}
                </label>
              ))}
            </div>
            {scene.preview && <p className="text-[15px] leading-[1.72] whitespace-pre-line text-muted-foreground wrap-anywhere">{scene.preview}</p>}
          </section>
        ) : (
          <p className="mt-6 rounded-xl bg-muted/50 p-4 text-sm">아직 시작 상황이 없어 대화할 수 없어요.</p>
        )}
        <div className="mt-6 flex min-w-0 flex-col gap-7 border-t pt-6">
          {scene && <FirstScene key={scene.key} work={w} scene={scene} />}
          <CharacterIntro name={w.title} description={w.description ?? ""} />
        </div>
      </article>
      {visit && related.length > 0 && (
        <section aria-label="함께 보면 좋은 캐릭터" className="mt-8 border-t pt-6">
          <h2 className="px-[18px] font-serif text-[21px] leading-tight font-bold tracking-tight">함께 보면 좋은 캐릭터</h2>
          <div className="mt-3 flex snap-x scroll-px-[18px] items-start gap-2.5 overflow-x-auto px-[18px] [scrollbar-width:none]">
            {related.map((other) => (
              <button key={other.workId} aria-label={other.title + " 상세 보기"} className={cn("w-[38%] max-w-40 shrink-0 snap-start text-left", PRESS)} onClick={() => visit(other)}>
                <Cover work={other} />
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-2xl gap-2 border-t bg-background/95 px-[18px] py-3 backdrop-blur">
        {!resume && !!scene?.talking && (
          <button className={cn("h-12 shrink-0 rounded-[10px] border bg-card px-4 text-base font-semibold disabled:opacity-50", PRESS)} disabled={busy} onClick={() => begin(true)}>
            새로 시작
          </button>
        )}
        <button
          className={cn("flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary text-base font-semibold text-primary-foreground disabled:opacity-50", PRESS)}
          disabled={busy || (!resume && !scene)}
          onClick={() => resume ? close() : begin()}
        >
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

/** 랭킹·태그·추천 줄의 표지. 웹처럼 순위 숫자는 그림 밖에 명조로 둔다. */
function Cover({ work, rank }: { work: Work; rank?: number }) {
  return (
    <>
      <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-[10px] bg-muted">
        <Artwork work={work} />
      </span>
      <span className="mt-2 flex min-w-0 items-start gap-2">
        {rank !== undefined && (
          <span className="shrink-0 font-serif text-2xl leading-tight font-bold text-primary italic tabular-nums">
            {rank}
            <span className="sr-only">위</span>
          </span>
        )}
        <span className="min-w-0">
          <span className="line-clamp-2 text-base leading-[1.35] font-bold tracking-tight wrap-anywhere">{work.title}</span>
          {work.creator && <span className="mt-0.5 block truncate text-[13px] leading-5 text-muted-foreground">{work.creator}</span>}
        </span>
      </span>
    </>
  );
}

function Covers({ works, visit, ranked }: { works: Work[]; visit: (w: Work) => void; ranked?: boolean }) {
  return (
    <section aria-label="작품 목록" className="grid grid-cols-2 items-start gap-x-3 gap-y-6 sm:grid-cols-3">
      {works.map((w, i) => (
        <button key={w.workId} aria-label={w.title + " 상세 보기"} className={cn("block min-w-0 text-left", PRESS)} onClick={() => visit(w)}>
          <Cover work={w} rank={ranked ? i + 1 : undefined} />
        </button>
      ))}
    </section>
  );
}

function Heading({ title, note }: { title: string; note: string }) {
  return (
    <div className="space-y-1.5">
      <h1 className="text-2xl leading-tight font-bold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}

function Nothing({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center gap-4 py-20 text-center text-[15px] text-muted-foreground">{children}</div>;
}

/** 손으로 넘기는 배너. 숫자 알약을 눌러도 다음 작품으로 간다. */
function Featured({ works, visit }: { works: Work[]; visit: (w: Work) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, move] = useState(0);
  return (
    <div className="relative">
      <div
        ref={track}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none]"
        onScroll={(e) => move(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {works.map((w) => (
          <button
            key={w.workId}
            className="relative flex h-24 w-full shrink-0 snap-center snap-always items-center overflow-hidden bg-[#271323] px-4 text-left text-white"
            onClick={() => visit(w)}
          >
            <span className="absolute inset-y-0 right-0 w-[48%] [&_img]:object-[50%_22%]">
              <Artwork work={w} />
            </span>
            <span className="absolute inset-0 bg-linear-to-r from-[#211020] from-52% via-[#211020]/70 via-66% to-transparent" />
            <span className="relative w-[64%] space-y-1">
              <span className="block text-xs font-semibold text-pink-200">지금 인기 있는 이야기</span>
              <strong className="line-clamp-1 text-[17px] tracking-tight">{w.title}</strong>
              <span className="line-clamp-1 text-xs text-white/85">{w.blurb || w.description}</span>
            </span>
          </button>
        ))}
      </div>
      <button
        aria-label="다음 작품 보기"
        className="absolute right-1 bottom-0 flex size-11 items-end justify-end p-2"
        onClick={() => {
          const el = track.current;
          if (el) el.scrollTo({ left: ((at + 1) % works.length) * el.clientWidth, behavior: "smooth" });
        }}
      >
        <span className="rounded-full bg-black/60 px-2 py-0.5 text-xs whitespace-nowrap text-white tabular-nums">
          {at + 1} / {works.length}
        </span>
      </button>
    </div>
  );
}

type Shelf = { id: string; title: string; match: (w: Work) => boolean };
function shelvesOf(items: Work[], tags: [string, number][], now: number) {
  const fresh = (w: Work) => !!w.publishedAt && now - Date.parse(w.publishedAt) < NEW_DAYS * 86_400_000;
  const shelves: Shelf[] = [
    { id: "only", title: "아른 온리", match: (w) => !!w.exclusive },
    { id: "new", title: "신작", match: fresh },
    ...(["BL", "HL", "GL"] as const).map((label) => ({
      id: label, title: label, match: (w: Work) => pairingBadges(w.pairing ?? "").includes(label),
    })),
    ...tags.slice(0, 8).filter(([tag]) => !/^(?:bl|hl|gl)$/i.test(tag)).map(([tag]) => ({
      id: "#" + tag, title: tag, match: (w: Work) => !!w.tags?.includes(tag),
    })),
  ];
  const label = (w: Work) =>
    w.exclusive ? "아른 온리" : items.length > 10 && (w.rank ?? 99) <= 10 ? "인기" : fresh(w) ? "신작" : w.official ? "공식" : undefined;
  // 전체와 다르지 않은 묶음은 고를 이유가 없다.
  return { label, shelves: shelves.filter((s) => { const n = items.filter(s.match).length; return n > 0 && n < items.length; }) };
}

function Explore(props: Props) {
  const { guest, modern, ranking, state, registerBack, registerLand, reload } = props;
  const [items, setItems] = useState(props.items);
  const [tab, choose] = useState<Tab>(ranking ? "랭킹" : "홈");
  const [query, setQuery] = useState("");
  const [search, searching] = useState(false);
  const [shelf, pickShelf] = useState("");
  const [picked, pickTags] = useState<string[]>([]);
  const [pairing, pickPairing] = useState("");
  const [pages, more] = useState(1);
  const [stack, setStack] = useState<Work[]>([]);
  const [now] = useState(() => Date.now());
  // 상세를 겹쳐 열어도 각 화면의 보던 자리로 돌아온다.
  const places = useRef<number[]>([]);
  const selected = stack.at(-1);
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tag of items.flatMap((w) => w.tags ?? [])) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const ranks = useMemo(() => [...items].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)), [items]);
  const { shelves, label } = useMemo(() => shelvesOf(items, tags, now), [items, tags, now]);
  const featured = ranks.filter((w) => w.coverId).slice(0, 5);
  const key = query.trim().replace(/^#/, "").toLowerCase();
  const found = key ? items.filter((w) => [w.title, w.creator, ...(w.tags ?? [])].join(" ").toLowerCase().includes(key)) : [];
  const match = shelves.find((s) => s.id === shelf)?.match;
  const works = match ? items.filter(match) : items;
  const tagged = items.filter((w) => picked.every((tag) => w.tags?.includes(tag)));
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
    pickShelf("");
    pickPairing("");
    pickTags(tag ? [tag] : []);
    more(1);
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
    state(!!selected, tab === "랭킹", !!selected || search || tab === "태그");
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
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div hidden={!!selected} className="mx-auto max-w-3xl px-[18px] pb-10">
        {modern && (
          <header className="flex h-14 items-center gap-1">
            <button className="mr-auto flex h-11 items-center" onClick={() => change("홈")}>
              <Brand />
            </button>
            <button
              aria-label={search ? "검색 닫기" : "검색"}
              className="grid size-11 place-items-center"
              onClick={() => {
                searching(!search);
                setQuery("");
              }}
            >
              {search ? <X size={21} /> : <Search size={21} />}
            </button>
            {guest && (
              <button className="h-11 pl-1 text-sm font-semibold" onClick={props.login}>
                로그인
              </button>
            )}
          </header>
        )}
        {(search || !modern) && (
          <label className="mb-3 flex h-12 items-center gap-2.5 rounded-xl border border-input bg-card px-3.5 focus-within:ring-2 focus-within:ring-ring/40">
            <Search size={17} className="shrink-0 text-muted-foreground" />
            <input
              aria-label="작품 찾기"
              placeholder="작품, 제작자, 태그 검색"
              type="search"
              autoFocus={search}
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-base outline-none [&::-webkit-search-cancel-button]:hidden"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            {query && (
              <button aria-label="검색어 지우기" className="-mr-2 grid size-9 place-items-center text-muted-foreground" onClick={() => setQuery("")}>
                <X size={17} />
              </button>
            )}
          </label>
        )}
        {looking ? (
          key ? (
            found.length ? (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">검색 결과 {found.length}</p>
                <Covers works={found} visit={visit} />
              </div>
            ) : (
              <Nothing>‘{query.trim()}’에 맞는 작품이 없어요</Nothing>
            )
          ) : (
            tags.length > 0 && <TagCloud title="인기 태그" tags={tags.slice(0, 16)} press={(tag) => change("태그", tag)} />
          )
        ) : (
          <>
            <nav className="flex h-11 items-center gap-4" aria-label="캐릭터 탐색">
              {tabs.map((t) => (
                <button key={t} aria-pressed={tab === t} onClick={() => change(t)}
                  className={cn("h-full text-[17px] font-bold", tab !== t && "text-muted-foreground")}>
                  {t}
                </button>
              ))}
            </nav>
            {!items.length && <Nothing>공개된 작품이 아직 없어요</Nothing>}
            {tab === "홈" && items.length > 0 && (
              <>
                {featured.length > 1 && <div className="mt-1"><Featured works={featured} visit={visit} /></div>}
                {shelves.length > 0 && (
                  <nav aria-label="작품 필터" className="-mx-[18px] my-2.5 flex gap-2 overflow-x-auto px-[18px] [scrollbar-width:none]">
                    {[{ id: "", title: "전체" }, ...shelves].map(({ id, title }) => (
                      <button key={id} aria-pressed={shelf === id} className="flex h-11 shrink-0 items-center"
                        onClick={() => { pickShelf(id); more(1); }}>
                        <span className={cn(CHIP, shelf === id ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}>{title}</span>
                      </button>
                    ))}
                  </nav>
                )}
                <section aria-label="작품 목록" className="mt-2 grid grid-cols-2 gap-x-2.5 gap-y-6 sm:grid-cols-3">
                  {works.slice(0, pages * PAGE).map((w) => (
                    <article className="min-w-0" key={w.workId}>
                      <button aria-label={w.title + " 상세 보기"} className={cn("group block w-full text-left", PRESS)} onClick={() => visit(w)}>
                        <PosterSummary title={w.title} blurb={w.blurb || w.description}>
                          <Artwork work={w} />
                        </PosterSummary>
                      </button>
                      {!!w.tags?.length && (
                        <div className="mt-1 flex h-8 items-center gap-1" aria-label="작품 태그">
                          {w.tags.slice(0, 2).map((t) => (
                            <button key={t} className="flex h-8 min-w-0 items-center" onClick={() => change("태그", t)}>
                              <span className="truncate rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground/80">#{t}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs leading-5 font-medium text-muted-foreground">
                        {w.creator && <span className="max-w-[56%] truncate">{w.creator}</span>}
                        {w.creator && label(w) && <span aria-hidden>·</span>}
                        {label(w) && <span className="truncate text-primary">{label(w)}</span>}
                      </p>
                    </article>
                  ))}
                </section>
                {works.length > pages * PAGE ? (
                  <div className="mt-6 flex justify-center">
                    <button className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-5 text-sm font-semibold", PRESS)} onClick={() => more(pages + 1)}>
                      작품 더보기 <ChevronDown aria-hidden className="size-4" />
                    </button>
                  </div>
                ) : (
                  <p className="mt-14 text-center font-serif text-[15px] text-muted-foreground">자꾸 아른거린다면, 아른</p>
                )}
              </>
            )}
            {tab === "랭킹" && items.length > 0 && (
              <div className="mt-3 space-y-5">
                <Heading title="캐릭터 랭킹" note="지금 가장 많이 사랑받는 캐릭터예요" />
                {genres.length > 1 && (
                  <div role="group" aria-label="관계 장르" className="inline-flex rounded-full bg-muted p-1">
                    {["", ...genres].map((g) => (
                      <button key={g} aria-pressed={pairing === g} onClick={() => pickPairing(g)}
                        className={cn("h-9 rounded-full px-4 text-sm", pairing === g ? "bg-card font-semibold shadow-sm" : "text-muted-foreground")}>
                        {g || "전체"}
                      </button>
                    ))}
                  </div>
                )}
                <Covers works={ranked} visit={visit} ranked />
              </div>
            )}
            {tab === "태그" && items.length > 0 && (
              <div className="mt-3 space-y-8">
                <Heading title="태그로 찾기" note={`여러 개를 고르면 모두 가진 캐릭터만 보여 드려요. (최대 ${MAX_TAGS}개)`} />
                {picked.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      {picked.map((tag) => (
                        <button key={tag} aria-label={tag + " 태그 빼기"} onClick={() => toggle(tag)}
                          className="flex min-h-9 items-center gap-1 rounded-full bg-primary/10 px-3 text-sm font-medium text-primary">
                          #{tag} <X aria-hidden className="size-3.5" />
                        </button>
                      ))}
                      <p className="ml-auto text-sm text-muted-foreground">캐릭터 {tagged.length}개</p>
                    </div>
                    {tagged.length ? <Covers works={tagged} visit={visit} /> : <Nothing>고른 태그를 모두 가진 캐릭터가 없어요</Nothing>}
                  </section>
                )}
                {tags.length ? <TagCloud title="인기 태그" tags={tags} picked={picked} press={(tag) => { toggle(tag); scrollTo(0, 0); }} /> : <Nothing>아직 태그가 없어요</Nothing>}
              </div>
            )}
          </>
        )}
      </div>
      {selected && <WorkDetail key={selected.workId + stack.length} {...props} start={start} work={selected} close={close} related={related} visit={visit} />}
    </div>
  );
}

function TagCloud({ title, tags, picked = [], press }: { title: string; tags: [string, number][]; picked?: string[]; press: (tag: string) => void }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-bold tracking-tight">{title}</h2>
      <div className="flex flex-wrap gap-2">
        {tags.map(([tag, count]) => (
          <button key={tag} aria-pressed={picked.includes(tag)} onClick={() => press(tag)}
            className="min-h-9 rounded-full border border-border/70 bg-card px-3.5 text-sm shadow-[0_1px_2px_rgb(0_0_0/0.03)] aria-pressed:border-primary/60 aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:shadow-none">
            #{tag}
            <span className="ml-1 text-xs text-muted-foreground/70">{count}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function openExplore(element: HTMLElement, props: Props, signal: AbortSignal) {
  element.dataset.surface = "explore";
  const root = createRoot(element);
  signal.addEventListener("abort", () => root.unmount(), { once: true });
  root.render(<Explore {...props} />);
}

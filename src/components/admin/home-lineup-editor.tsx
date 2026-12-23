"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowRightLeft, ChevronDown, Ellipsis, Plus, RotateCcw, Search, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { PosterImage } from "@/components/character/poster-image";
import { promotionOrder } from "@/components/home/first-shelves";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { saveHomeLineup } from "@/lib/actions/admin-home-lineup";
import { HOME_PAGE_SIZE } from "@/lib/discover";
import type { HomeArea, HomeLineup, HomeLineups, LineupItem } from "@/lib/queries/home-lineup";
import { cn } from "@/lib/utils";

type Shelf = "opening" | "later";
const labels = { opening: "첫 화면", later: "더보기 이후" };
const areas = { home: "홈 전체", christmas: "크리스마스 기획전", boost: "신작 부스트" };
type Promotion = { ids: string[]; automatic: Pick<HomeLineup, Shelf> };
const normalize = (text: string) => text.replace(/\s+/g, "").toLowerCase();

function Picker({ catalog, draft, shelf, add, promotion }: {
  catalog: LineupItem[];
  draft: HomeLineup;
  shelf: Shelf;
  add: (id: string) => void;
  promotion: boolean;
}) {
  const [search, setSearch] = useState("");
  const query = normalize(search);
  const results = catalog.filter(item => !query ||
    [item.name, item.creatorName, item.tagline, item.id].some(s => normalize(s).includes(query)));
  const full = shelf === "opening" && draft.opening.length >= HOME_PAGE_SIZE;
  return (
    <>
      <div className="relative">
        <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
        <Input type="search" className="h-10 pl-9" aria-label="작품명, 제작자, 한 줄 소개 검색" placeholder="작품명, 제작자, 한 줄 소개 검색"
          value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      {full && <p className="text-xs text-muted-foreground">빈자리가 없어요. 표지의 ··· 메뉴에서 한 편을 먼저 옮겨 주세요.</p>}
      <ul key={query} aria-label="공개 캐릭터" className="-mx-1 min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain px-1">
        {!results.length && <li className="py-10 text-center text-sm text-muted-foreground">일치하는 공개 작품이 없어요.</li>}
        {results.map(item => {
          const index = draft.opening.indexOf(item.id);
          const here = draft[shelf].includes(item.id);
          const selected = promotion && !here ? null :
            index !== -1 ? `첫 화면 ${index + 1}` : draft.later.includes(item.id) ? "더보기" : null;
          return (
            <li key={item.id}>
              <button type="button" className="group flex w-full items-center gap-2.5 rounded-lg px-1 py-2 text-left enabled:hover:bg-muted enabled:focus-visible:bg-muted disabled:cursor-default"
                aria-label={selected ? `${item.name} · ${selected}` : `${item.name} ${labels[shelf]}에 추가`}
                disabled={full || !!selected} onClick={() => add(item.id)}>
                <span className="relative h-12 w-10 shrink-0 overflow-hidden rounded-md bg-muted"><PosterImage src={item.imageUrl} /></span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm leading-snug font-medium">{item.isAdult && <span className="mr-1 text-xs text-destructive">19</span>}{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.creatorName}</span>
                </span>
                {selected ? <span className="shrink-0 text-xs font-medium text-muted-foreground">{selected}</span> :
                  <Plus className={cn("size-5 shrink-0 text-primary", full && "opacity-30")} />}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function HomeLineupEditor({ initial, catalog, promotions }: {
  initial: HomeLineups;
  catalog: LineupItem[];
  promotions: Record<"christmas" | "boost", Promotion>;
}) {
  const [area, setArea] = useState<HomeArea>("home");
  const [edits, setEdits] = useState<Partial<HomeLineups>>({});
  const [shelf, setShelf] = useState<Shelf>("opening");
  const [pickerOpen, setPickerOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const promotion = area === "home" ? null : promotions[area];
  const saved = initial[area];
  const current = edits[area] ?? saved;
  const custom = promotion && promotionOrder(current, promotion.ids);
  const draft = promotion ? { ...current, ...(custom ?? promotion.automatic) } : current;
  const candidates = promotion ? catalog.filter(item => promotion.ids.includes(item.id)) : catalog;
  const byId = new Map(candidates.map(item => [item.id, item]));
  const missing = [...draft.opening, ...draft.later].filter(id => !byId.has(id));
  const changed = !!edits[area];
  const ids = draft[shelf];
  const opening = shelf === "opening";
  const full = draft.opening.length >= HOME_PAGE_SIZE;

  function openPicker() {
    const search = sidebar.current?.querySelector("input");
    if (search?.offsetWidth) search.focus();
    else setPickerOpen(true);
  }

  function update(next: HomeLineup) {
    if (pending) return;
    setError("");
    const same = next.opening.join() === saved.opening.join() && next.later.join() === saved.later.join();
    setEdits(prev => ({ ...prev, [area]: same ? undefined : next }));
  }

  function place(id: string, target: Shelf | null) {
    const next = { ...draft, opening: draft.opening.filter(i => i !== id), later: draft.later.filter(i => i !== id) };
    if (target === "opening" && next.opening.length >= HOME_PAGE_SIZE) return;
    if (target) next[target].push(id);
    update(next);
    setPickerOpen(false);
    if (target !== shelf) toast(target ? `${labels[target]}로 옮겼어요.` : "자동 추천으로 돌렸어요.");
  }

  function reorder(id: string, to: number) {
    if (!ids.includes(id) || ids[to] === id) return;
    const next = ids.filter(i => i !== id);
    next.splice(to, 0, id);
    update({ ...draft, [shelf]: next });
  }

  function save() {
    startTransition(async () => {
      try {
        const result = await saveHomeLineup(current, area);
        if (!result.ok) return setError(result.error);
        setEdits(prev => ({ ...prev, [area]: undefined }));
        toast.success(area === "home" ? "홈 캐릭터 편성을 저장했어요." : `${areas[area]} 편성을 저장했어요.`);
      } catch {
        setError("저장 결과를 확인할 수 없어요. 새로고침 후 편성을 확인해 주세요.");
      }
    });
  }

  const picker = <Picker key={area} catalog={candidates} draft={draft} shelf={shelf} promotion={!!promotion} add={id => place(id, shelf)} />;
  return (
    <div data-track-mask>
      <div role="group" aria-label="홈 편성 영역" className="mb-3 flex gap-1 rounded-xl bg-muted p-1 sm:w-fit">
        {(["home", "christmas", "boost"] as const).map(key => (
          <button type="button" key={key} disabled={pending} aria-pressed={area === key}
            onClick={() => { setArea(key); setShelf("opening"); setOver(null); setError(""); }}
            className="relative min-h-10 grow rounded-lg px-1 text-xs font-semibold whitespace-nowrap text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm sm:px-5 sm:text-sm">
            {areas[key]}
            {edits[key] && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"><span className="sr-only">저장 전</span></span>}
          </button>
        ))}
      </div>
      {promotion && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-muted-foreground">
            <strong className="mr-2 text-foreground">{custom ? "직접 편성" : "자동 편성"}</strong>
            {area === "christmas" ? "기획전 참여작" : "공개 7일 안의 신작과 부스트 대상"} {candidates.length}편
          </p>
          {(current.opening.length > 0 || current.later.length > 0) ? (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => {
              update({ ...current, opening: [], later: [] });
              setShelf("opening");
            }}><Shuffle /> 자동 편성으로 복원</Button>
          ) : candidates.length > 0 && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => update(draft)}>이 순서로 고정</Button>
          )}
        </div>
      )}
      <div className="sticky top-[var(--header-height)] z-20 mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-background py-2">
        <div className="flex gap-4" role="group" aria-label="편성 위치">
          {(["opening", "later"] as const).map(key => (
            <button key={key} type="button" aria-pressed={shelf === key} onClick={() => setShelf(key)}
              className="flex min-h-10 items-center gap-1.5 border-b-2 border-transparent text-sm font-semibold text-muted-foreground aria-pressed:border-primary aria-pressed:text-foreground">
              {labels[key]}<span className="text-xs tabular-nums">{draft[key].length}{key === "opening" && ` / ${HOME_PAGE_SIZE}`}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 max-sm:w-full">
          <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="lg" className="mr-auto md:hidden" disabled={pending || !candidates.length || (opening && full)}><Plus /> 추가</Button>
            </DialogTrigger>
            <DialogContent data-track-mask className="flex h-[75dvh] flex-col">
              <DialogHeader>
                <DialogTitle>캐릭터 추가</DialogTitle>
                <DialogDescription>고른 작품은 {labels[shelf]} 맨 끝에 추가돼요.</DialogDescription>
              </DialogHeader>
              {picker}
            </DialogContent>
          </Dialog>
          <Button variant="ghost" size="lg" disabled={pending || !changed} onClick={() => update(saved)}><RotateCcw /> 되돌리기</Button>
          <Button size="lg" onClick={save} disabled={pending || !changed || !!missing.length}>{pending ? "저장 중…" : "변경 저장"}</Button>
        </div>
        {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
      </div>

      {!!missing.length && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3 text-sm">
          현재 공개 목록에 없는 작품 {missing.length}편을 편성에서 빼야 저장할 수 있어요.
          <Button variant="outline" onClick={() => update({ ...draft, opening: draft.opening.filter(id => byId.has(id)), later: draft.later.filter(id => byId.has(id)) })}>
            미노출 작품 빼기
          </Button>
        </div>
      )}
      <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(16rem,32%)]">
        <section className="min-w-0" aria-label={`${labels[shelf]} 편성 미리보기`}>
          <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
            {promotion ? opening
              ? "표지를 끌거나 번호를 눌러 순서를 바꾸세요. 직접 편성하면 고른 작품만 먼저 보여요."
              : "직접 편성하면 첫 화면에서 뺀 작품과 새로 참여한 작품은 더보기에서 이 순서로 보여요."
              : opening ? "표지를 끌거나 번호를 눌러 순서를 바꾸세요. 빈자리에는 신작과 완성도 높은 작품이 자동으로 들어가고, 세 칸까지는 4·8·12번째에 나눠 보여요."
              : "홈 전체와 자동 편성 중인 일반 필터에서는 더보기 이후에 보여요. 홈 이어보기에서도 빠져요."}
          </p>
          <ol className={cn("grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3", !(promotion && ids.length === 3) && "xl:grid-cols-4")}>
            {ids.map((id, index) => {
              const item = byId.get(id);
              const title = item?.name ?? "현재 미노출";
              return (
                <li key={id} className="min-w-0"
                  onDragOver={event => { event.preventDefault(); setOver(index); }}
                  onDrop={event => { event.preventDefault(); reorder(event.dataTransfer.getData("text/plain"), index); setOver(null); }}>
                  <div className={cn("relative aspect-4/5 overflow-hidden rounded-xl bg-muted", index === over && "ring-2 ring-primary ring-offset-2")}>
                    <div className="absolute inset-0 cursor-grab active:cursor-grabbing" draggable={!pending}
                      onDragStart={event => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", id); }}
                      onDragEnd={() => setOver(null)}>
                      <div className="pointer-events-none size-full"><PosterImage src={item?.imageUrl ?? null} /></div>
                    </div>
                    <label className="absolute top-2 left-2 flex h-9 items-center rounded-lg bg-black/75 text-sm font-bold text-white">
                      <select aria-label={`${title} 순서`} value={index + 1} disabled={pending} onChange={event => reorder(id, event.target.selectedIndex)}
                        className="h-full min-w-12 cursor-pointer appearance-none rounded-lg bg-transparent pr-5 pl-2.5 tabular-nums">
                        {ids.map((_, pos) => <option className="bg-background text-foreground" key={pos}>{pos + 1}</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-1 size-4" />
                    </label>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button aria-label={`${title} 편성 메뉴`} disabled={pending} size="icon-lg" className="absolute top-2 right-2 bg-black/70 text-white hover:bg-black/90"><Ellipsis /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52" data-track-mask>
                        <DropdownMenuItem className="min-h-10" disabled={!item || (!opening && full)} onSelect={() => place(id, opening ? "later" : "opening")}>
                          <ArrowRightLeft />{opening ? "더보기로 옮기기" : full ? "첫 화면에 빈자리 없음" : "첫 화면으로 옮기기"}
                        </DropdownMenuItem>
                        {!promotion && <DropdownMenuItem className="min-h-10" onSelect={() => place(id, null)}><Shuffle />{item ? "자동 추천으로 돌리기" : "편성에서 빼기"}</DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm leading-snug font-semibold">{item?.isAdult && <span className="mr-1 text-xs text-destructive">19</span>}{title}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{item?.creatorName ?? id.slice(0, 8)}</p>
                </li>
              );
            })}
            {!promotion && opening && Array.from({ length: HOME_PAGE_SIZE - ids.length }, (_, index) => (
              <li key={index}>
                <button type="button" className="flex aspect-4/5 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/30 text-xs text-muted-foreground hover:border-primary hover:text-primary"
                  aria-label={`${ids.length + index + 1}번 자동 추천 · 캐릭터 추가`} onClick={openPicker}>
                  <Plus className="size-5" /> 자동 추천
                </button>
              </li>
            ))}
          </ol>
          {promotion && opening && !ids.length && <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {candidates.length ? "모든 작품이 ‘작품 보기’를 눌러야 보여요." : "지금 이 영역에 노출할 수 있는 작품이 없어요."}
          </p>}
          {!opening && !ids.length && <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">더보기 이후로 옮긴 작품이 없어요.</p>}
          <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
            {promotion ? "직접 편성은 이 영역에서만 홈 전체 설정보다 우선해요. 노출 기간이 끝난 작품은 자동으로 빠져요."
              : "자동 추천으로 돌린 작품은 첫 화면에 다시 나올 수 있어요. 랭킹은 바뀌지 않아요."}
            {" "}장르 선호, 성인 인증, 차단과 공개 상태에 따라 실제 홈이 달라져요.
          </p>
        </section>
        <aside ref={sidebar} className="sticky top-[calc(var(--header-height)+5rem)] hidden max-h-[calc(100dvh-var(--header-height)-7rem)] flex-col gap-3 rounded-2xl border bg-card p-4 md:flex">
          <h2 className="text-base font-bold">{labels[shelf]}에 추가</h2>
          {picker}
        </aside>
      </div>
    </div>
  );
}
